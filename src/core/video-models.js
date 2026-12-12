// 整段视频沿用 DSH 已注册的 Chat Completions 线路。pi-ai 的聊天传输目前只接文字和图片，
// 所以在这里补充 video_url 请求格式，线路、认证和模型目录仍来自 DSH。
import { defaultModel } from './llm.js'
import { moduleLabel, recordUsage } from './usage.js'
import { videoRequestBody } from './video-request.js'

const CATALOG_TTL_MS = 60_000
const MAX_CATALOG_BYTES = 4 * 1024 * 1024
const MAX_ERROR_BYTES = 8192
const catalogCache = new WeakMap()

function providerRoute(dsh, provider) {
  const llm = dsh.llm || dsh.get('llm')
  const entry = llm?.listConfigurableProviders?.().find((item) => item.provider === provider)
  const settings = dsh.get('settings')
  if (!entry || !settings?.describe || !Array.isArray(entry.settingsPath)) return null
  const desc = settings.describe({ redactSecrets: true }).find(({ ns }) => ns === entry.settingsNs)
  const profile = entry.settingsPath.reduce((value, key) => value?.[key], desc?.value)
  if (profile?.api !== 'openai-completions') return null
  if (!profile.apiKeyEnv && entry.nativeAuth?.oauth) return null
  try {
    const base = new URL(profile.baseURL || entry.defaultBaseURL)
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) return null
    return {
      provider,
      base: base.href.replace(/\/+$/, '').replace(/\/chat\/completions$/, ''),
      revision: desc.revision,
      apiKeyEnv: profile.apiKeyEnv,
      nativeEnv: entry.nativeAuth?.env || [],
      headers: profile.headers,
    }
  } catch {
    return null
  }
}

async function routeHeaders(dsh, route) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(route.headers || {})) headers.set(name, value)
  const credentials = dsh.get('credentials')
  const refs = route.apiKeyEnv ? [route.apiKeyEnv] : route.nativeEnv
  for (const ref of refs) {
    const key = credentials?.resolve ? (await credentials.resolve(ref))?.value : process.env[ref]
    if (!key) continue
    headers.set('authorization', `Bearer ${key}`)
    return headers
  }
  if (route.apiKeyEnv || (refs.length && !headers.has('authorization'))) throw new Error('所选 DSH 线路的凭据不可用')
  return headers
}

async function readJsonWithin(response, maxBytes) {
  if (!response.body) return null
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > maxBytes) return null
    text += decoder.decode(chunk, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

async function readCatalog(dsh, route) {
  const headers = await routeHeaders(dsh, route)
  headers.set('accept', 'application/json')
  const response = await fetch(`${route.base}/models`, {
    headers, redirect: 'error', signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    return null
  }
  const data = (await readJsonWithin(response, MAX_CATALOG_BYTES))?.data
  if (!Array.isArray(data)) return null
  return new Set(data.filter((model) => {
    const modalities = model?.inputModalities ?? model?.modalities?.input ?? model?.architecture?.input_modalities
    return typeof model?.id === 'string' && Array.isArray(modalities) && modalities.includes('video')
  }).map(({ id }) => id))
}

function videoIds(dsh, route, refresh) {
  let cache = catalogCache.get(dsh)
  if (!cache) catalogCache.set(dsh, cache = new Map())
  const hit = cache.get(route.provider)
  const now = Date.now()
  if (!refresh && hit?.base === route.base && hit.revision === route.revision && hit.expires > now) return hit.ids
  const ids = readCatalog(dsh, route).catch(() => null)
  const entry = { base: route.base, revision: route.revision, expires: now + CATALOG_TTL_MS, ids }
  cache.set(route.provider, entry)
  void ids.then((result) => { if (!result) entry.expires = Date.now() + 5000 })
  return ids
}

/** 只为当前注册线路的完整模型 ID 返回视频能力。目录探测失败时沿用 DSH 的显式声明。 */
export async function providerVideoModels(dsh, provider, models, { refresh = false } = {}) {
  const declared = new Set(models.filter((m) => Array.isArray(m.inputModalities) && m.inputModalities.includes('video'))
    .map((m) => m.id || m.model))
  try {
    const route = providerRoute(dsh, provider)
    if (route) for (const id of await videoIds(dsh, route, refresh) || []) declared.add(id)
  } catch { /* 旧版 DSH 或线路目录暂时不可用 */ }
  return declared
}

export function videoModelOf(cfg) {
  const { provider, model } = cfg?.model?.videoUnderstandingModel || {}
  return provider && model ? { provider, model } : null
}

export function resolveVideoModel(dsh, cfg) {
  const explicit = videoModelOf(cfg)
  return videoRouteOf(dsh, explicit || defaultModel(dsh, cfg), { requireDeclaration: !explicit })
}

export async function videoRouteOf(dsh, target, { requireDeclaration = false } = {}) {
  if (!target) return null
  try {
    const route = providerRoute(dsh, target.provider)
    if (!route) return null
    const llm = dsh.llm || dsh.get('llm')
    const models = await llm.listModels(target.provider)
    const model = models.find((entry) => (entry.id || entry.model) === target.model)
    if (!model) return null
    if (requireDeclaration && !model.inputModalities?.includes('video') && !(await videoIds(dsh, route))?.has(target.model)) return null
    return { ...route, model: target.model }
  } catch {
    return null
  }
}

export async function describeVideo(dsh, route, { prompt, sourceUrl, localPath, ffmpeg, durationSec, signal, module = 'video-understand' }) {
  const body = await videoRequestBody({ model: route.model, prompt, sourceUrl, localPath, ffmpeg, durationSec, signal })
  const configured = await routeHeaders(dsh, route)
  const request = { provider: route.provider, model: route.model, baseURL: route.base, sessionId: 'aurabot-background' }
  const headers = dsh.waterfall?.('llm-pi-ai/request-headers', request, configured, () => configured) ?? configured
  headers.set('content-type', 'application/json')
  // 整段视频请求可能按时长计费。遇到错误由调用方降级到截图。
  const timeout = AbortSignal.timeout(120_000)
  const response = await fetch(`${route.base}/chat/completions`, {
    method: 'POST', headers, redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body,
  })
  if (!response.ok) {
    const failure = (await readJsonWithin(response, MAX_ERROR_BYTES).catch(() => null))?.error
    const upstreamSizeError = response.status === 400 && /\bHTTP 413\b|\brequest bod(?:y|ies) must be at most\b/i.test(failure?.message || '')
    const status = upstreamSizeError ? 413 : response.status
    const detail = status === 413 ? '，请求体超过线路上限'
      : status === 429 && failure?.code === 'insufficient_quota' ? '，线路额度已用完' : ''
    const error = new Error(`DSH 模型 ${route.provider}/${route.model} 的整段视频请求返回 HTTP ${status}（请求体 ${Buffer.byteLength(body)} 字节）${detail}`)
    error.status = status
    throw error
  }
  const data = await response.json()
  const usage = data?.usage
  if (usage) recordUsage({
    module: moduleLabel(module), provider: route.provider, model: route.model,
    usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens,
      cacheReadTokens: usage.prompt_tokens_details?.cached_tokens },
  })
  const text = data?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('DSH 模型未返回视频画面描述')
  return { text: text.trim(), usage, model: route.model }
}
