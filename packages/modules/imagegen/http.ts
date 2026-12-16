import { providerFetch } from '../../../src/core/llm/usage/proxy.ts'
import { fetchImage } from '../../../src/core/net/index.ts'
import { openAIRequest } from './openai.ts'
import { arkRequest, isArk } from './ark.ts'
function fill(tpl, vars) {
  return String(tpl ?? '').replace(/\{(\w+)\}/g, (m, k) =>
    vars[k] === undefined || vars[k] === null ? m : String(vars[k]),
  )
}

function dimsOf(size) {
  const m = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(String(size || ''))
  return m ? { width: m[1], height: m[2] } : { width: '', height: '' }
}

function dotted(obj, path) {
  let cur = obj
  for (const k of String(path || '')
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (cur === null || cur === undefined) return null
    cur = cur[k]
  }
  return cur ?? null
}

function findImage(obj, depth = 0) {
  if (depth > 6 || obj === null || obj === undefined) return null
  if (typeof obj === 'string') {
    if (/^data:image\//i.test(obj)) return obj
    if (/^https?:\/\//i.test(obj) && /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(obj)) return obj
    return null
  }
  if (Array.isArray(obj)) {
    for (const it of obj) {
      const r = findImage(it, depth + 1)
      if (r) return r
    }
    return null
  }
  if (typeof obj === 'object') {
    for (const k of [
      'url',
      'image',
      'imageUrl',
      'image_url',
      'output',
      'data',
      'images',
      'result',
    ]) {
      if (k in obj) {
        const r = findImage(obj[k], depth + 1)
        if (r) return r
      }
    }
    for (const v of Object.values(obj)) {
      const r = findImage(v, depth + 1)
      if (r) return r
    }
  }
  return null
}

const UNSUPPORTED_REFERENCE = '这个生图服务不支持参考图'
export const isUnsupportedReference = (error) => error?.message === UNSUPPORTED_REFERENCE

function customFields(cp) {
  const method = String(cp.method || 'GET').toUpperCase() === 'GET' ? 'GET' : 'POST'
  const params = (Array.isArray(cp.params) ? cp.params : [])
    .map((p) => ({ key: String(p && p.key != null ? p.key : '').trim(), value: p ? p.value : '' }))
    .filter((p) => p.key)
  return { method, params }
}

export function customSupportsReference(cp, placeholder = '{image}') {
  const { method, params } = customFields(cp)

  const sentParams =
    method === 'POST'
      ? Object.values(Object.fromEntries(params.map((p) => [p.key, p.value])))
      : params.map((p) => p.value)
  return [String(cp.url || '').split('#')[0], ...sentParams].some((v) =>
    String(v || '').includes(placeholder),
  )
}

export const isSingleReferenceOnly = (error) => error?.code === 'SINGLE_REFERENCE_ONLY'

function serviceError(status, message, image) {
  if (image && [400, 422].includes(status)) {
    const match = message.match(
      /(?:at most|max(?:imum)?(?: of)?|up to|only|最多|只支持|仅支持)\s*([1-8])\s*(?:(?:input|reference)\s*)?(?:images?|张)/i,
    )
    const single =
      /(?:only (?:one|a single) (?:input )?image|(?:multiple images|image array|image\[\]).*(?:not support|unsupported)|(?:not support|unsupported).*multiple images|(?:最多|只支持|仅支持).*一张)/i.test(
        message,
      )
    const limit = match ? Number(match[1]) : single ? 1 : 0
    if (limit)
      return Object.assign(new Error(`这个生图服务最多支持 ${limit} 张参考图`), {
        code: limit === 1 ? 'SINGLE_REFERENCE_ONLY' : 'REFERENCE_LIMIT',
        referenceLimit: limit,
      })
  }
  const unsupported =
    [404, 405, 415, 501].includes(status) ||
    ([400, 422].includes(status) &&
      /(?:(?:unsupported|not support|does not support|not available|unknown|unrecognized).*(?:image|edit|model)|(?:image|edit|model).*(?:unsupported|not support|does not support|not available)|不支持.*(?:图|编辑|模型)|(?:图|编辑|模型).*不支持)/i.test(
        message,
      ))
  const error: any = new Error(image && unsupported ? UNSUPPORTED_REFERENCE : message)
  error.imageRequestFailed = true
  error.imageStatus = status
  return error
}

export function customRequest(imageGen, prompt, image, images = image ? [image] : []) {
  const cp = imageGen.custom || {}
  const { method, params } = customFields(cp)
  const { width, height } = dimsOf(imageGen.size)
  const raw = {
    prompt,
    model: imageGen.model || '',
    size: imageGen.size || '',
    width,
    height,
    image: image ? image.toString('base64') : '',
    images: JSON.stringify(images.map((buf) => buf.toString('base64'))),
  }
  const enc = {
    ...raw,
    prompt: encodeURIComponent(prompt),
    image: encodeURIComponent(raw.image),
    images: encodeURIComponent(raw.images),
  }
  if (images.length && !customSupportsReference(cp) && !customSupportsReference(cp, '{images}'))
    throw serviceError(415, UNSUPPORTED_REFERENCE, image)
  if (images.length > 1 && !customSupportsReference(cp, '{images}'))
    throw Object.assign(new Error('这个生图服务仅支持单张参考图'), {
      code: 'SINGLE_REFERENCE_ONLY',
    })
  let url = fill(cp.url, enc)
  if (method === 'GET' && params.length) {
    const q = params
      .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(fill(p.value, raw))}`)
      .join('&')
    const hashAt = url.indexOf('#')
    const base = hashAt < 0 ? url : url.slice(0, hashAt)
    const fragment = hashAt < 0 ? '' : url.slice(hashAt)
    url = base + (base.includes('?') ? '&' : '?') + q + fragment
  }

  const headers: Record<string, any> = {}
  if (imageGen.apiKey) headers.authorization = `Bearer ${imageGen.apiKey}`

  let body
  if (method === 'POST') {
    const obj: Record<string, any> = {}
    for (const p of params)
      obj[p.key] =
        cp.bodyType !== 'form' && p.value === '{images}'
          ? images.map((buf) => buf.toString('base64'))
          : fill(p.value, raw)
    if (cp.bodyType === 'form') {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(obj).toString()
    } else {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(obj)
    }
  }
  return { url, method, headers, body }
}

const imageDataUrlPrefix = /^\s*data:image\/[^;,\s]+;base64,/i

async function valueToBuffer(v) {
  if (typeof v !== 'string' || !v) throw new Error('生图接口没有返回图片')
  if (imageDataUrlPrefix.test(v)) return Buffer.from(v.replace(imageDataUrlPrefix, ''), 'base64')
  if (/^https?:\/\//i.test(v))
    return fetchImage(v, { maxBytes: 20 * 1024 * 1024, allowLocal: false, timeoutMs: 120000 })
  throw new Error('生图接口返回的既不是图片地址也不是图片')
}

export function createHttpAdapters(fetch, log) {
  async function viaImages(c, prompt, image, refs) {
    const base = String(c.baseUrl || '').replace(/\/+$/, '')
    if (!base || !c.model) throw new Error('还没填生图服务地址或模型')
    const headers: Record<string, string> = image ? {} : { 'content-type': 'application/json' }
    if (c.apiKey) headers.authorization = `Bearer ${c.apiKey}`

    const hasFallback = Boolean(
      c.fallbackEnabled && Array.isArray(c.fallbacks) && c.fallbacks.length,
    )

    const ark = isArk(c)
    const { body, requestBody, path } = ark
      ? arkRequest(c, prompt, refs)
      : openAIRequest(c, prompt, refs)
    if (ark) headers['content-type'] = 'application/json'
    let r, j
    let retries = 0
    for (;;) {
      try {
        r = await providerFetch(
          { module: '生图', provider: ark ? 'ark' : 'openai', model: c.model },
          fetch,
        )(`${base}/images/${path}`, {
          method: 'POST',
          headers,
          body: requestBody || JSON.stringify(body),
          signal: AbortSignal.timeout(180000),
        })
      } catch (error) {
        error.imageRequestFailed = true
        error.imageNetworkFailure = true
        throw error
      }
      j = await r.json().catch(() => ({}))
      if (r.ok) break
      const message = j?.error?.message || j?.message || `HTTP ${r.status}`
      const bad =
        !ark &&
        !image &&
        r.status === 400 &&
        ['response_format', 'image_size'].find((k) => k in body && message.includes(k))
      if (bad) {
        delete body[bad]
        continue
      }

      if (!c.gif && !hasFallback && r.status >= 500 && r.status <= 504 && retries < 2) {
        retries += 1
        const wait = retries === 1 ? 1000 : 3000
        log.warn?.(`生图接口 HTTP ${r.status}，${wait / 1000}s 后重试（第 ${retries}/2 次）`)
        await new Promise((resolve) => setTimeout(resolve, wait))
        continue
      }
      throw serviceError(r.status, message, image)
    }
    const item = (j.data || j.images || [])[0] || {}
    if (item.error) throw Error(item.error.message || '生图失败')
    let buf
    if (item.b64_json) buf = Buffer.from(item.b64_json.replace(imageDataUrlPrefix, ''), 'base64')
    else if (item.url)
      buf = await fetchImage(item.url, {
        maxBytes: 20 * 1024 * 1024,
        allowLocal: false,
        timeoutMs: 120000,
      })
    else throw new Error('生图服务没有返回图片')
    return buf
  }

  async function viaCustom(c, prompt, image, refs) {
    const cp = c.custom || {}
    if (!cp.url) throw new Error('还没填自定义生图接口地址')
    const req = customRequest(c, prompt, image, refs)
    log.info(`生图请求：${req.method} ${image ? '（含参考图）' : req.url.slice(0, 160)}`)
    let r
    try {
      r = await providerFetch({ module: '生图', provider: 'custom', model: c.model }, fetch)(
        req.url,
        {
          method: req.method,
          headers: req.headers,
          body: req.body,
          signal: AbortSignal.timeout(180000),
        },
      )
    } catch (error) {
      error.imageRequestFailed = true
      error.imageNetworkFailure = true
      throw error
    }
    const type = String(r.headers.get('content-type') || '')

    if (type.startsWith('image/')) {
      if (!r.ok) throw serviceError(r.status, `HTTP ${r.status}`, image)
      return Buffer.from(await r.arrayBuffer())
    }
    const j = await r.json().catch(() => null)
    if (!r.ok)
      throw serviceError(
        r.status,
        (j && (j.error?.message || j.message)) || `HTTP ${r.status}`,
        image,
      )
    if (!j) throw new Error('生图接口没有返回图片')
    const v = (cp.responsePath ? dotted(j, cp.responsePath) : null) || findImage(j)
    if (!v) throw new Error('生图接口没有返回图片地址')
    return valueToBuffer(v)
  }

  return { viaImages, viaCustom }
}
