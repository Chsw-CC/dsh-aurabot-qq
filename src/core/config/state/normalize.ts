import { LEGACY_SATORI_PLATFORMS } from './satori-platform.ts'
import { proxyOptions } from '../github-mirrors.ts'
import { normalizeProactiveAccounts } from '../../../chat/proactive-settings.ts'
import { defaultPatterns, usesPreviousDefaultPatterns } from '../shape/outbound-patterns.ts'
import { mediaLimits } from '../../message/media/limits.ts'
import { ownersOf } from '../owners.ts'
import { normalizePools } from './key-pool.ts'
import type { RawPools } from './key-pool.ts'
import { normalizeMemberFilter } from '../../../chat/inbound/filter/member-filter.ts'
import { normalizeChatEfforts } from '../chat-effort.ts'
import { normalizeChatModels } from '../chat-model.ts'
import { normalizeBotOverrides } from '../bot-overrides.ts'
import { inputWaitLimit, normalizeRoomSettings } from '../../../chat/policy/room-settings.ts'
import { DEFAULT_GROUP_POLICY } from '../../../chat/policy/rules/group.ts'
import { LEVELS, PERM_LEVELS } from '../../../chat/policy/rules/access.ts'
import { DELEGATED_COMMANDS, isDelegatedCommandKey } from '../../../chat/policy/rules/delegation.ts'
import { DEFAULT_TIER_DAYS } from '../../../persona/memory-tiers.ts'
import { normalizeEmotions } from '../../../persona/emotions.ts'
import { allowNewOwnerChats, validInboundAccess } from '../../../chat/inbound/filter/global-access.ts'
import { DEFAULTS } from '../shape/defaults.ts'
import { channelIdList, chatIdList } from '../../bot/id.ts'
import { sandboxAdapterId } from '../../bot/sandbox.ts'
import { migrateSandbox } from './sandbox.ts'
import { migrateOneBot } from './onebot.ts'
import { deepMerge, isObj } from './shared.ts'
import type { AurabotConfig, NoticeWorkspace } from '../shape/defaults.ts'
import type { RawConfig } from './shared.ts'

const BIG = 1e6 // 没有天然上限的数值：只防手滑填出离谱值，不当真限制
const num = (v: unknown, d: number, lo: number, hi: number): number => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
}
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
const hhmm = (v: unknown, d: string): string => (/^\d{1,2}:\d{2}$/.test(String(v)) ? String(v) : d)
// 严格校验 'YYYY-MM-DD'（面板手填/配置文件手改都可能乱），非法日期当没填。
const dateKey = (v: unknown): string => {
  const s = String(v ?? '').trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return ''
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? s : ''
}
// 请求头：正常是字符串（一行一个）；手写成对象 / 数组时展开成同样的多行文本，
// 免得下游按行解析时认不出来，静默把头全丢掉。
const headerLines = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join('\n')
  if (isObj(v)) return Object.entries(v).map(([k, x]) => `${k}: ${x ?? ''}`).join('\n')
  return v == null ? '' : String(v)
}
// 请求体：正常是字符串；手写成对象 / 数组时序列化回去（占位符 {text} / {reqid} 照样能替换）
const bodyText = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (isObj(v) || Array.isArray(v)) return JSON.stringify(v, null, 2)
  return v == null ? '' : String(v)
}

// 上报开关：总开关 + 按工作区的覆盖。工作区路径原样当键（调用方会先规范化），
// 覆盖项只认布尔值，别的（0、''、null）一律当「没写」，跟随总开关。
function normalizeNotice (v: unknown): AurabotConfig['notice'] {
  const o = isObj(v) ? v : {}
  const out: AurabotConfig['notice'] = { enabled: bool(o.enabled, true), approval: bool(o.approval, true), question: bool(o.question, true), windowSec: 8, workspaces: {} }
  // 合并窗口：审批/选项请求到齐后等多久再推 QQ。范围 1 ~ 60 秒，默认 8（够几条一起到，又不至于太慢）
  const winSec = Number(o.windowSec)
  out.windowSec = Number.isFinite(winSec) ? Math.min(60, Math.max(1, Math.round(winSec))) : 8
  const ws = isObj(o.workspaces) ? o.workspaces : {}
  for (const [key, val] of Object.entries(ws)) {
    const path = String(key || '').trim()
    if (!path) continue
    const w = isObj(val) ? val : {}
    const item: NoticeWorkspace = {}
    if (typeof w.approval === 'boolean') item.approval = w.approval
    if (typeof w.question === 'boolean') item.question = w.question
    out.workspaces[path] = item
  }
  return out
}

export function normalize (raw: RawConfig | null | undefined): AurabotConfig {
  const c = deepMerge<AurabotConfig>(DEFAULTS, raw)
  migrateOneBot(c)
  migrateSandbox(c)
  if (isObj(raw?.imageGen) && raw.imageGen.apiKey && !raw.imageGen.baseUrl) c.imageGen.baseUrl = ''
  // 几个老字段是从原始配置里直接读的（不经过 deepMerge），先摘出来，免得每处都判一遍
  const market = isObj(c.ext?.market) ? c.ext.market : undefined
  c.github = proxyOptions(isObj(raw?.github) ? raw.github : market)
  if (market) {
    const { proxyEnabled, proxies, ...settings } = market
    c.ext = { ...c.ext, market: settings }
  }
  const rawMemory = isObj(raw?.memory) ? raw.memory : {} as RawConfig
  c.enabled = bool(c.enabled, false)
  c.debug = bool(c.debug, false)
  // 指令前缀：只认字符串和 null（null = 无前缀），去重、去空串；坏数据落回默认
  const prefixes = Array.isArray(c.commandPrefixes) ? c.commandPrefixes : []
  const cleaned = []
  for (const item of prefixes) {
    if (item === null) { if (!cleaned.includes(null)) cleaned.push(null); continue }
    const p = String(item ?? '').trim()
    if (p && !cleaned.includes(p)) cleaned.push(p)
  }
  c.commandPrefixes = cleaned.length ? cleaned : [null, '/']
  c.middlewareAfterCommand = bool(c.middlewareAfterCommand, false)
  c.conversationContext = { enabled: bool(c.conversationContext?.enabled, false) }
  if (!isObj(c.persona)) c.persona = structuredClone(DEFAULTS.persona)
  c.persona.bindings = Array.isArray(c.persona.bindings) ? c.persona.bindings.filter(row => row &&
    typeof row.platform === 'string' && row.platform && typeof row.persona === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(row.persona) &&
    (!row.botId || typeof row.botId === 'string') &&
    (!row.type && !row.id || ['group', 'private', 'channel', 'user'].includes(row.type) && typeof row.id === 'string' && row.id)) : []
  c.owners = ownersOf(raw || {})
  c.approvalNotify = bool(c.approvalNotify, true)
  c.notice = normalizeNotice(raw?.notice)
  c.approvalViaChat = bool(c.approvalViaChat, true)
  // 等主人回复授权的时长：坏数据一律回 5 分钟；范围夹在 30 秒 ~ 30 分钟（太短来不及看，太长把回合堵死）
  const approvalSec = Number(c.approvalTimeoutSec)
  c.approvalTimeoutSec = Number.isFinite(approvalSec) ? Math.min(1800, Math.max(30, Math.round(approvalSec))) : 300
  // 只认绝对路径（Windows 的 D:\\… 或 Linux 的 /…），别的当没填
  c.workspaceDir = String(c.workspaceDir || '').trim()
  if (c.workspaceDir && !/^([a-zA-Z]:[\\/]|\/)/.test(c.workspaceDir)) c.workspaceDir = ''
  c.media = mediaLimits(c.media)
  delete (c.model as Record<string, unknown>).vision
  c.ownerLevel = LEVELS.includes(c.ownerLevel) ? c.ownerLevel : 'full'
  c.longTasks = bool(c.longTasks, true)
  c.subagentBackground = bool(c.subagentBackground, false)
  c.chatModels = normalizeChatModels(c.chatModels)
  c.chatEfforts = normalizeChatEfforts(c.chatEfforts)
  const level = raw?.whitelistLevel ?? (isObj(raw?.profilePerms) ? raw.profilePerms.whitelist : undefined)
  c.whitelistLevel = PERM_LEVELS.find((item) => item === level) ?? 'owner'
  delete (c as RawConfig).profilePerms
  c.capabilityAllow = Object.fromEntries(['image', 'song', 'video'].map((key) => {
    const ids = Array.isArray(c.capabilityAllow?.[key]) ? c.capabilityAllow[key] : []
    return [key, chatIdList(ids)]
  })) as AurabotConfig['capabilityAllow']
  const commandKeys = [...new Set([...DELEGATED_COMMANDS, ...Object.keys(c.commandAllow || {}).filter(isDelegatedCommandKey)])]
  c.commandAllow = Object.fromEntries(commandKeys.map((key) => {
    const ids = Array.isArray(c.commandAllow?.[key]) ? c.commandAllow[key] : []
    return [key, chatIdList(ids)]
  }))
  c.allow = { private: chatIdList(c.allow.private), groups: channelIdList(c.allow.groups) }
  // 发文件：开关、大小上限、额外允许的目录（只认绝对路径；空行忽略）
  c.consoleNetwork = { ...DEFAULTS.consoleNetwork }
  if (!isObj(c.files)) c.files = structuredClone(DEFAULTS.files)
  if (!isObj(c.security)) c.security = structuredClone(DEFAULTS.security)
  c.security.lanFileDirectory = typeof c.security.lanFileDirectory === 'string' ? c.security.lanFileDirectory.trim() : ''
  c.security.dangerConfirm = bool(c.security.dangerConfirm, true)
  delete (c.security as RawConfig).downloadMaxMB
  c.security.ssrfMode = c.security.ssrfMode === 'loose' ? 'loose' : 'strict'
  // 浏览器后端开关（老配置没有 browser 段也要补出默认值）
  if (!isObj(c.browser)) c.browser = structuredClone(DEFAULTS.browser)
  c.browser.useDshSidebar = bool(c.browser.useDshSidebar, false)
  c.browser.executablePath = String(c.browser.executablePath || '').trim()
  c.browser.idleMinutes = num(c.browser.idleMinutes, 10, 1, 1440)
  c.browser.enableSearchTools = bool(c.browser.enableSearchTools, true)
  c.update = { unstable: c.update?.unstable === true }
  c.files.enabled = bool(c.files.enabled, true)
  const legacyDownloadLimit = isObj(raw?.security) ? raw.security.downloadMaxMB : undefined
  const configuredLimit = isObj(raw?.files) ? raw.files.maxMB : undefined
  c.files.maxMB = num(configuredLimit == null || configuredLimit === 50 ? legacyDownloadLimit ?? configuredLimit : configuredLimit, 50, 1, 2048)
  c.files.imageByPath = bool(c.files.imageByPath, true)
  c.files.dirs = (Array.isArray(c.files.dirs) ? c.files.dirs : String(c.files.dirs || '').split(/[\n,，;；]+/))
    .map((s) => String(s).trim()).filter((s) => /^([a-zA-Z]:[\\/]|\/)/.test(s)).slice(0, 20)
  const g = c.group
  Reflect.deleteProperty(g, 'privateCommandsEnabled')
  g.disabledGroups = channelIdList(g.disabledGroups)
  g.moduleOnlyGroups = channelIdList(g.moduleOnlyGroups)
  delete (c as RawConfig).wakeWords
  delete (g as RawConfig).wakeWords
  delete (g as RawConfig).interests
  delete (g as RawConfig).minRelevance
  delete (g as RawConfig).minRecentMessages
  delete (g as RawConfig).activeWindowSec
  g.proactiveEnabled = bool(g.proactiveEnabled, true)
  g.engagedEnabled = typeof g.engagedEnabled === 'boolean' ? g.engagedEnabled : null
  g.interjectChance = num(g.interjectChance, 0.15, 0, 1)
  g.cooldownSec = num(g.cooldownSec, 90, 0, BIG)
  g.maxPerHour = num(g.maxPerHour, 6, 0, BIG)
  g.mustMaxPerHour = num(g.mustMaxPerHour, 100, 0, BIG)
  if (!Array.isArray(g.quietHours) || g.quietHours.length !== 2) g.quietHours = DEFAULT_GROUP_POLICY.quietHours
  g.quietHours = g.quietHours.map((h) => num(h, 0, 0, 23))
  // 对外静默窗口：这段内只有主人叫得醒她。两个数字相同（或没写）一律当不启用
  const clockHour = (v: unknown): string | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim())
    if (!m) return null
    const h = Number(m[1])
    const mi = Number(m[2])
    if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return null
    return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0')
  }
  g.guestQuietFrom = clockHour(g.guestQuietFrom)
  g.guestQuietTo = clockHour(g.guestQuietTo)
  if (!g.guestQuietFrom || !g.guestQuietTo || g.guestQuietFrom === g.guestQuietTo) {
    g.guestQuietFrom = null
    g.guestQuietTo = null
  }
  delete g.guestQuietHours
  if (!isObj(g.overrides)) g.overrides = {}
  for (const o of Object.values(g.overrides)) {
    if (!isObj(o)) continue
    for (const key of ['proactiveEnabled', 'engagedEnabled']) {
      if (typeof o[key] !== 'boolean') delete o[key] // 没写 / 非法值跟随全局，不把 'false' 当开
    }
  }
  if (!isObj(g.ownerBrief)) g.ownerBrief = { enabled: true, lines: 24, groups: [] }
  g.ownerBrief.enabled = bool(g.ownerBrief.enabled, true)
  g.ownerBrief.lines = num(g.ownerBrief.lines, 24, 1, 30)
  g.ownerBrief.groups = channelIdList(g.ownerBrief.groups)
  // 群聊里的本机工具：默认关；只有明确写了 owner 才开（all 已移除，写 all 也按 off 处理）
  g.ownerTools = ['members', 'owner'].includes(g.ownerTools) ? g.ownerTools : 'off'
  g.ownerToolsGroups = channelIdList(g.ownerToolsGroups)
  c.memory.adaptStyle = c.memory.adaptStyle !== false
  c.voice.autoChance = num(c.voice.autoChance, 0, 0, 1)
  c.voice.autoMaxChars = num(c.voice.autoMaxChars, 80, 1, BIG)
  c.voice.emojiSeparate = c.voice.emojiSeparate !== false
  // 通用 HTTP 引擎（接火山 / 阿里 / 讯飞这类云 TTS）：method 只认 GET / POST，其余当 GET；
  // 地址、请求头、请求体一律转成字符串——手改 config.json 写成对象、数组或数字时，也按原意
  // 拼得出去，不会变成 "[object Object]" 或者带着填错的空格。
  if (!isObj(c.voice.http)) c.voice.http = structuredClone(DEFAULTS.voice.http)
  c.voice.http.urlTemplate = String(c.voice.http.urlTemplate ?? '').trim()
  c.voice.http.method = String(c.voice.http.method ?? '').trim().toUpperCase() === 'POST' ? 'POST' : 'GET'
  c.voice.http.headers = headerLines(c.voice.http.headers)
  c.voice.http.body = bodyText(c.voice.http.body)
  c.voice.http.sampleRate = num(c.voice.http.sampleRate, 24000, 8000, 48000)
  // 豆包预设：Key 去两端空白并限长（粘整段文件时不会把整个配置撑爆），音色 id 也限长；
  // resourceId 只认这两个合法值，填别的当没填（留空时按音色自己认）
  if (!isObj(c.voice.volcano)) c.voice.volcano = structuredClone(DEFAULTS.voice.volcano)
  c.voice.volcano.apiKey = String(c.voice.volcano.apiKey ?? '').trim().slice(0, 400)
  c.voice.volcano.voiceType = String(c.voice.volcano.voiceType ?? '').trim().slice(0, 120) || DEFAULTS.voice.volcano.voiceType
  c.voice.volcano.resourceId = ['seed-tts-1.0', 'seed-tts-2.0'].includes(String(c.voice.volcano.resourceId))
    ? String(c.voice.volcano.resourceId)
    : ''
  c.voice.volcano.speedRatio = num(c.voice.volcano.speedRatio, 1, 0.5, 2)
  // Breeze 语音：地址 / 音色 id / 语气说明；Key 不回显（publicConfig 里换成 keySet）
  if (!isObj(c.voice.breeze)) c.voice.breeze = structuredClone(DEFAULTS.voice.breeze)
  const bz = c.voice.breeze
  bz.mode = ['cloud', 'local'].includes(String(bz.mode)) ? String(bz.mode) : 'cloud'
  bz.url = String(bz.url ?? '').trim().slice(0, 400) || DEFAULTS.voice.breeze.url
  bz.key = String(bz.key ?? '').trim().slice(0, 400)
  bz.voiceId = String(bz.voiceId ?? '').trim().slice(0, 200)
  bz.siteUrl = String(bz.siteUrl ?? '').trim().slice(0, 400) || DEFAULTS.voice.breeze.siteUrl
  bz.email = String(bz.email ?? '').trim().slice(0, 200)
  bz.password = String(bz.password ?? '').slice(0, 400)
  bz.autoClaim = bz.autoClaim !== false
  bz.model = String(bz.model ?? '').trim().slice(0, 100) || DEFAULTS.voice.breeze.model
  bz.languageCode = String(bz.languageCode ?? '').trim().slice(0, 20) || DEFAULTS.voice.breeze.languageCode
  bz.instructions = String(bz.instructions ?? '').trim().slice(0, 500)
  bz.outputFormat = String(bz.outputFormat ?? '').trim().slice(0, 60) || DEFAULTS.voice.breeze.outputFormat
  bz.guidanceScale = num(bz.guidanceScale, 0, 0, 20)
  bz.timeoutMs = num(bz.timeoutMs, 60000, 5000, 600000)
  // MiniMax 语音：地址 / 音色 id / 模型 / 情绪；Key 不回显（publicConfig 里换成 apiKeySet）
  if (!isObj(c.voice.minimax)) c.voice.minimax = structuredClone(DEFAULTS.voice.minimax)
  c.voice.minimax.apiKey = String(c.voice.minimax.apiKey ?? '').trim().slice(0, 400)
  c.voice.minimax.baseUrl = String(c.voice.minimax.baseUrl ?? '').trim().slice(0, 400) || DEFAULTS.voice.minimax.baseUrl
  c.voice.minimax.voiceId = String(c.voice.minimax.voiceId ?? '').trim().slice(0, 200) || DEFAULTS.voice.minimax.voiceId
  c.voice.minimax.model = ['speech-2.8-turbo', 'speech-2.8-hd', 'speech-2.6-turbo', 'speech-2.6-hd'].includes(String(c.voice.minimax.model))
    ? String(c.voice.minimax.model)
    : DEFAULTS.voice.minimax.model
  c.voice.minimax.emotion = ['auto', 'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised', 'calm'].includes(String(c.voice.minimax.emotion))
    ? String(c.voice.minimax.emotion)
    : 'auto'
  c.voice.minimax.speed = num(c.voice.minimax.speed, 1, 0.5, 2)
  c.voice.minimax.pitch = num(c.voice.minimax.pitch, 0, -12, 12)
  // 云端语音识别：provider 只认内置两项和 custom；地址/模型留空时由 asr.js 用预置默认值
  if (!isObj(c.voice.asrApi)) c.voice.asrApi = structuredClone(DEFAULTS.voice.asrApi)
  const asrApi = c.voice.asrApi
  asrApi.provider = ['', 'modelscope', 'huggingface', 'siliconflow', 'openai', 'custom'].includes(asrApi.provider) ? asrApi.provider : ''
  for (const k of ['baseUrl', 'model', 'apiKey', 'modelscopeToken', 'language']) asrApi[k] = String(asrApi[k] ?? '').trim()
  asrApi.baseUrl = asrApi.baseUrl.replace(/\/+$/, '')
  asrApi.prefer = ['platform', 'cloud'].includes(asrApi.prefer) ? asrApi.prefer : 'platform'
  c.voice.http.fallback = ['edge', 'text'].includes(c.voice.http.fallback) ? c.voice.http.fallback : 'windows'
  c.stickers.autoChance = num(c.stickers.autoChance, 0, 0, 1)
  c.stickers.limitTagged = bool(c.stickers.limitTagged, false)
  c.stickers.keywordExemption = bool(c.stickers.keywordExemption, false)
  // 主动贴表情：自己的概率（默认 0.15），不从 autoChance 取值；老配置里存成 null 的按默认算
  c.stickers.reactChance = num(c.stickers.reactChance ?? 0.15, 0.15, 0, 1)
  c.stickers.reactMaxPerHour = num(c.stickers.reactMaxPerHour, 10, 0, BIG)
  c.stickers.react = bool(c.stickers.react, false)
  Reflect.deleteProperty(c.stickers, 'faces')
  c.stickers.collectWho = ['owner', 'all', 'privateWhitelist'].includes(c.stickers.collectWho) ? c.stickers.collectWho : 'owner'
  delete (c.stickers as RawConfig).collectMode
  c.stickers.maxPerHour = num(c.stickers.maxPerHour, 20, 0, BIG)
  c.stickers.maxLibrary = num(c.stickers.maxLibrary, 300, 1, BIG)
  c.stickers.maxSide = num(c.stickers.maxSide, 520, 80, 4096)
  // 起名单独挑的模型：两半都填了才认；填一半 / 脏数据都当没填（回落到聊天模型）
  c.stickers.captionModel = (() => {
    const m = isObj(c.stickers.captionModel) ? c.stickers.captionModel : {} as RawConfig
    const provider = String(m.provider || '').trim()
    const model = String(m.model || '').trim()
    return provider && model ? { provider, model } : { provider: '', model: '' }
  })()
  const lookModel = isObj(c.personaLook?.visionModel) ? c.personaLook.visionModel : {} as RawConfig
  const lookProvider = typeof lookModel.provider === 'string' ? lookModel.provider.trim() : ''
  const lookName = typeof lookModel.model === 'string' ? lookModel.model.trim() : ''
  c.personaLook = { visionModel: lookProvider && lookName ? { provider: lookProvider, model: lookName } : { provider: '', model: '' } }
  c.speakUp.accounts = normalizeProactiveAccounts(c.speakUp.accounts)
  c.speakUp.idleMinutes = num(c.speakUp.idleMinutes, 40, 1, BIG)
  c.speakUp.nudge = bool(c.speakUp.nudge, true)
  c.speakUp.minIntervalMinutes = num(c.speakUp.minIntervalMinutes, 90, 1, BIG)
  c.speakUp.maxIntervalMinutes = Math.max(c.speakUp.minIntervalMinutes, num(c.speakUp.maxIntervalMinutes, 240, 1, BIG))
  // 留空就是 20，上限不封顶
  const perDayRaw = c.speakUp.maxPerDay as unknown
  c.speakUp.maxPerDay = perDayRaw === '' || perDayRaw == null ? 20 : num(perDayRaw, 20, 0, BIG)
  c.speakUp.reminderEnabled = bool(c.speakUp.reminderEnabled, true)
  c.speakUp.reminderLimit = Math.min(10, Math.max(1, Math.round(num(c.speakUp.reminderLimit, 5, 1, 10))))
  c.speakUp.reminderRetry = bool(c.speakUp.reminderRetry, true)
  c.speakUp.allow = chatIdList(Array.isArray(c.speakUp.allow) ? c.speakUp.allow : [])
  c.mood.halfLifeHours = num(c.mood.halfLifeHours, 3, 0.1, BIG)
  c.mood.base = num(c.mood.base, 60, 0, 100)
  delete (c.mood as RawConfig).judge
  // 心情项：坏项/重复键丢弃、一条不剩回落到出厂五项。
  c.mood.emotions = normalizeEmotions(c.mood.emotions)
  for (const k of ['tts', 'image', 'song', 'asr', 'video']) c.local[k] = bool(c.local[k], false)
  c.local.videoTimeoutMin = num(c.local.videoTimeoutMin, 20, 1, BIG)
  c.local.ffmpegPath = String(c.local.ffmpegPath || '').trim()
  delete c.mood.maxInjectPerDay
  delete c.memory.consolidateAt
  c.memory.consolidateTimes = [...new Set((Array.isArray(c.memory.consolidateTimes) ? c.memory.consolidateTimes : String(c.memory.consolidateTimes || '').split(/[\s,，]+/)).map((t) => hhmm(t, '')).filter(Boolean).map((t) => t.padStart(5, '0')))].sort().slice(0, 4)
  if (!c.memory.consolidateTimes.length) c.memory.consolidateTimes = ['04:00', '16:00']
  if (!isObj(c.chat)) c.chat = structuredClone(DEFAULTS.chat)
  c.chat.triggers = { ...DEFAULTS.chat.triggers, ...c.chat.triggers }
  for (const key of Object.keys(DEFAULTS.chat.triggers)) c.chat.triggers[key] = bool(c.chat.triggers[key], DEFAULTS.chat.triggers[key])
  c.chat.seedHistory = bool(c.chat.seedHistory, true)
  c.chat.seedHistoryCount = num(c.chat.seedHistoryCount, 20, 1, BIG)
  // 'auto' = 按本轮有无工具调用来决定（纯对话轮分条发、带工具的轮合并正文）
  c.chat.everyStep = typeof c.chat.everyStep === 'boolean' ? c.chat.everyStep : 'auto'
  // 近似去重阈值：面板给的是 0–1，配置被手改出界（负数 / >1）时会让「相似度 ≥ 阈值」恒真或恒假，这里收一下。
  const dupRaw = c.chat.dupSimilarity as unknown
  c.chat.dupSimilarity = dupRaw === undefined || dupRaw === null || dupRaw === ''
    ? 0.45
    : (Number.isFinite(Number(dupRaw)) ? Math.min(1, Math.max(0, Number(dupRaw))) : 0.45)
  c.chat.rescueFromThinking = bool(c.chat.rescueFromThinking, false)
  c.chat.thinkingGuard = { enabled: bool(c.chat.thinkingGuard?.enabled, true) }
  c.chat.replyMarker = { enabled: bool(c.chat.replyMarker?.enabled, false) }
  // ACP 标记净化：enabled 默认开（零成本正则）；modelFallback 默认关（要花 token 与延迟）。
  c.chat.acpSanitize = {
    enabled: bool(c.chat.acpSanitize?.enabled, true),
    modelFallback: bool(c.chat.acpSanitize?.modelFallback, false),
    modelMaxChars: Math.round(num(c.chat.acpSanitize?.modelMaxChars, 800, 100, 4000)),
    modelTimeoutMs: Math.round(num(c.chat.acpSanitize?.modelTimeoutMs, 4000, 500, 15000)),
  }
  c.chat.maxInputWaitSec = inputWaitLimit(c.chat.maxInputWaitSec, DEFAULTS.chat.maxInputWaitSec)
  c.chat.turnTimeoutMinutes = num(c.chat.turnTimeoutMinutes, 30, 0, 180)
  c.memory.recallCount = num(c.memory.recallCount, 6, 0, BIG)
  // 总数护栏：0 表示不限制（直接 recallCount + 联想 assoc.recall）；设了就封顶，防止上下文爆掉
  c.memory.recallTotal = Math.round(num(c.memory.recallTotal, 0, 0, BIG))
  // beta 侧新增：召回最低相关度门槛
  c.memory.recallMinRelevance = num(c.memory.recallMinRelevance, DEFAULTS.memory.recallMinRelevance, 0, 1)
  c.memory.recallMode = c.memory.recallMode === 'trigger' ? 'trigger' : 'always'
  // 遗忘基数：1~365 天。超出范围或非数字回默认 20，不让脏配置把记忆一夜清空。
  c.memory.retentionBase = Math.round(num(c.memory.retentionBase, 20, 1, 365))
  c.memory.recallTriggers = [...new Set((Array.isArray(c.memory.recallTriggers) ? c.memory.recallTriggers : String(c.memory.recallTriggers || '').split(/[\n,，;；]+/)).filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 100)
  for (const k of ['chatImpression', 'gistEnabled', 'shortTerm', 'followUp', 'profileOnlyAcquainted']) c.memory[k] = bool(c.memory[k], true)
  c.memory.dislikeSilence = num(c.memory.dislikeSilence, 0.85, 0, 1)
  c.memory.shortTermHours = num(c.memory.shortTermHours, 2, 0.1, BIG)
  c.memory.shortTermIdleMinutes = num(c.memory.shortTermIdleMinutes, 3, 0, BIG)
  c.memory.shortTermChars = Math.round(num(c.memory.shortTermChars, 150, 1, BIG))
  c.memory.recallHintMaxChars = Math.round(num(c.memory.recallHintMaxChars, 900, 300, 4000))
  for (const k of ['profileFieldChars', 'profilePeople', 'profileChars', 'chatImpressionChars', 'gistDays', 'impressionDays', 'gistDailyBatches']) c.memory[k] = Math.round(num(c.memory[k], DEFAULTS.memory[k], 0, BIG))
  if (!isObj(c.memory.tierDays)) c.memory.tierDays = {}
  for (const k of Object.keys(DEFAULT_TIER_DAYS)) c.memory.tierDays[k] = Math.round(num(c.memory.tierDays[k], DEFAULT_TIER_DAYS[k], 0, BIG))
  // 老版本的 0 是当时的默认值，不是谁选的：升级后改成留 7 天，以后面板里再选 0 才算数
  c.memory.passiveGroups = channelIdList(c.memory.passiveGroups)
  const keepUnset = rawMemory.keepChatlogDays === 0 && !rawMemory.keepChatlogSet
  c.memory.keepChatlogDays = keepUnset ? 7 : num(c.memory.keepChatlogDays, 7, -1, 3650)
  c.memory.keepChatlogSet = true
  c.memory.mergeGroups = bool(c.memory.mergeGroups, false)
  c.memory.residentMaxChars = num(c.memory.residentMaxChars, 1200, 200, 4000)
  c.memory.preferPersonal = bool(c.memory.preferPersonal, true)
  for (const k of ['instantCommands', 'groupMemory', 'searchRrf']) c.memory[k] = bool(c.memory[k], true)
  c.memory.sharing = rawMemory.sharing === 'off' || rawMemory.sharing === 'owner' || rawMemory.sharing === 'groups'
    ? rawMemory.sharing : g.ownerBrief.enabled === false ? 'off' : 'groups'
  c.memory.sharedGroups = channelIdList(rawMemory.sharedGroups ?? g.ownerBrief.groups)
  c.memory.sharedLines = num(rawMemory.sharedLines ?? g.ownerBrief.lines, 24, 1, 30)
  c.memory.crossContext = bool(c.memory.crossContext, false)
  c.memory.extractIdleMinutes = num(c.memory.extractIdleMinutes, 30, 0, BIG)
  c.memory.extractMinLines = Math.round(num(c.memory.extractMinLines, 20, 1, BIG))
  c.memory.extractDailyBatches = Math.round(num(c.memory.extractDailyBatches, 24, 0, BIG))
  if (!isObj(c.memory.capacity)) c.memory.capacity = structuredClone(DEFAULTS.memory.capacity)
  for (const k of ['auto', 'event', 'diary']) c.memory.capacity[k] = Math.round(num(c.memory.capacity[k], DEFAULTS.memory.capacity[k], 0, BIG))
  c.memory.eventExpireDays = num(c.memory.eventExpireDays, 90, -1, BIG)
  // 记忆压缩：具体的事慢慢淡忘、概括成长期印象（默认开；可以关；多少天以前的细节才参与概括）
  c.memory.compress = bool(c.memory.compress, true)
  c.memory.compressAfterDays = Math.round(num(c.memory.compressAfterDays, 14, 1, 365))
  if (!isObj(c.memory.vector)) c.memory.vector = structuredClone(DEFAULTS.memory.vector)
  const vector = c.memory.vector
  vector.enabled = bool(vector.enabled, false)
  vector.provider = ['siliconflow', 'ark', 'openai', 'ollama', 'custom'].includes(vector.provider) ? vector.provider : 'siliconflow'
  for (const k of ['baseUrl', 'model', 'apiKey']) vector[k] = String(vector[k] || '').trim()
  vector.baseUrl = vector.baseUrl.replace(/\/+$/, '')
  vector.dimensions = Math.round(num(vector.dimensions, 0, 0, 8192))
  vector.batchSize = Math.round(num(vector.batchSize, 10, 1, 64))
  vector.queryTimeoutMs = Math.round(num(vector.queryTimeoutMs, 3000, 500, 15000))
  vector.headers = headerLines(vector.headers)
  // 检索方式：本地小模型（离线，推荐）或自己配的在线服务。
  // 老配置只有 baseUrl、没有 mode（DEFAULTS 会补上 'local'，所以要拿原始输入判断），
  // 这时按「填了地址就是在用在线服务」跑，不然升级后向量检索会悄悄失效。
  const rawVec = isObj(rawMemory.vector) ? rawMemory.vector : {} as RawConfig
  const declaredMode = String(rawVec.mode || '').trim().toLowerCase()
  // mode 是**派生值**（本地小模型 / 在线服务），不是用户直接填的配置项：
  // 定义成不可枚举属性，这样 Object.entries / deepEqual 看不到它（升级兼容测试要求
  // 配置结构和 DEFAULTS 完全一致），也不会被写进配置文件「变成用户显式选择」，
  // 但 cfg.memory.vector.mode 仍能正常读。
  // rawVec.modeExplicit === false 表示这是 normalize 出来的对象（不是用户原始输入）：
  // 再 normalize 时不要把派生 mode 误当成显式选择。
  const explicitMode = (declaredMode === 'remote' || declaredMode === 'local') && rawVec.modeExplicit !== false
  Object.defineProperty(vector, 'mode', {
    value: explicitMode ? declaredMode : (vector.baseUrl ? 'remote' : 'local'),
    enumerable: false,
    writable: true,
    configurable: true,
  })
  // 区分「用户明确选了 local/remote」和「没写 mode、按 baseUrl 推出来的默认」。
  // 前者在 partial 保存时必须保留；后者要让老客户端只传 baseUrl 仍能切到 remote。
  Object.defineProperty(vector, 'modeExplicit', { value: explicitMode, enumerable: false, writable: true, configurable: true })
  if (!isObj(c.memory.rerank)) c.memory.rerank = structuredClone(DEFAULTS.memory.rerank)
  const rerank = c.memory.rerank
  rerank.enabled = bool(rerank.enabled, false)
  for (const k of ['baseUrl', 'model', 'apiKey']) rerank[k] = String(rerank[k] || '').trim()
  rerank.baseUrl = rerank.baseUrl.replace(/\/+$/, '').replace(/\/rerank$/i, '')
  rerank.model = rerank.model || DEFAULTS.memory.rerank.model
  rerank.topN = Math.round(num(rerank.topN, 20, 2, 50))
  rerank.timeoutMs = Math.round(num(rerank.timeoutMs, 2000, 500, 10_000))
  // 向量联想：建边阈值、每个节点最多几条边、每次召回最多带几条
  if (!isObj(c.memory.assoc)) c.memory.assoc = structuredClone(DEFAULTS.memory.assoc)
  c.memory.assoc.enabled = bool(c.memory.assoc.enabled, true)
  c.memory.assoc.minSim = num(c.memory.assoc.minSim, DEFAULTS.memory.assoc.minSim, 0.3, 0.95)
  c.memory.assoc.limit = Math.round(num(c.memory.assoc.limit, DEFAULTS.memory.assoc.limit, 1, 8))
  c.memory.assoc.recall = Math.round(num(c.memory.assoc.recall, DEFAULTS.memory.assoc.recall, 0, 5))
  // 跳数：0 = 只建边不联想，1 = A→B，2 = A→B→C。**封顶 3**，再多就是套娃了。
  c.memory.assoc.hops = Math.round(num(c.memory.assoc.hops, DEFAULTS.memory.assoc.hops, 0, 3))
  c.memory.assoc.hopDecay = num(c.memory.assoc.hopDecay, DEFAULTS.memory.assoc.hopDecay, 0.1, 1)
  // 想起总数护栏：0 = 不额外限制（= 直接 recallCount + 联想 assoc.recall）
  c.memory.recallTotal = Math.round(num(c.memory.recallTotal, 0, 0, BIG))
  // 行为驱动的档位升档
  if (!isObj(c.memory.tierGrow)) c.memory.tierGrow = structuredClone(DEFAULTS.memory.tierGrow)
  c.memory.tierGrow.enabled = bool(c.memory.tierGrow.enabled, true)
  c.memory.tierGrow.perDay = num(c.memory.tierGrow.perDay, DEFAULTS.memory.tierGrow.perDay, 0, 0.2)
  c.memory.tierGrow.minHitDays = Math.round(num(c.memory.tierGrow.minHitDays, DEFAULTS.memory.tierGrow.minHitDays, 0, 60))
  c.memory.tierGrow.cap = num(c.memory.tierGrow.cap, DEFAULTS.memory.tierGrow.cap, 0, 1)
  // 几次联想折算成一天。1 表示联想和直接命中一样重；默认 2 表示联想更轻。
  c.memory.tierGrow.assocPerHitDay = Math.round(num(c.memory.tierGrow.assocPerHitDay, DEFAULTS.memory.tierGrow.assocPerHitDay, 1, 20))
  for (const key of ['tier2', 'tier3']) {
    if (!isObj(c.memory.tierGrow[key])) c.memory.tierGrow[key] = { ...DEFAULTS.memory.tierGrow[key] }
    c.memory.tierGrow[key].hitDays = Math.round(num(c.memory.tierGrow[key].hitDays, DEFAULTS.memory.tierGrow[key].hitDays, 0, 365))
    c.memory.tierGrow[key].imp = num(c.memory.tierGrow[key].imp, DEFAULTS.memory.tierGrow[key].imp, 0, 1)
  }
  // @ 了别人时不算叫她（只挡必回，仍然可以插话）；默认关，保持原行为
  g.ignoreAtOthers = bool(g.ignoreAtOthers, DEFAULT_GROUP_POLICY.ignoreAtOthers)
  // 看白名单里别的群：off 关 / private 主人和私聊里的群成员（默认）/ group 群里的成员也行
  g.crossRead = ['off', 'group'].includes(g.crossRead) ? g.crossRead : 'private'
  delete (c as RawConfig).merge
  delete (c as RawConfig).forward
  // 旧版用户黑名单始终生效；升级时保留明确配置过的拦截。
  if (isObj(raw?.inboundAccess) && !Object.hasOwn(raw.inboundAccess, 'blacklistEnabled') &&
      Array.isArray(raw.inboundAccess.blockedUsers) && raw.inboundAccess.blockedUsers.length) c.inboundAccess.blacklistEnabled = true
  if (!validInboundAccess(c.inboundAccess)) c.inboundAccess = { ...structuredClone(DEFAULTS.inboundAccess), limitGroups: true, limitPrivate: true }
  if (!isObj(raw?.inboundAccess) || !Object.hasOwn(raw.inboundAccess, 'allBots')) c.inboundAccess = allowNewOwnerChats(c.inboundAccess, c.owners)
  c.inboundAccess.limitGroups = true
  c.inboundAccess.limitPrivate = true
  const oldMembers = normalizeMemberFilter(raw?.memberFilter)
  if (oldMembers.enabled) {
    for (const row of oldMembers.rules) {
      if (row.scope === 'groups' && !row.groups.length) continue
      c.inboundAccess.blacklistEnabled = true
      c.inboundAccess.blockedUsers = [...c.inboundAccess.blockedUsers, { platform: '*', id: row.userId, channels: row.scope === 'all' ? '*' : row.groups }]
    }
  }
  delete (c as Record<string, unknown>).memberFilter
  delete (c as RawConfig).titleFilter
  g.burstMax = num(g.burstMax, 8, 1, BIG)
  g.engagedMax = num(g.engagedMax, 6, 0, 10)
  g.burstWindowSec = num(g.burstWindowSec, 120, 1, BIG)
  if (c.voice.keyPools) c.voice.keyPools = normalizePools(c.voice.keyPools)
  c.voice.fishApiKey = String(c.voice.fishApiKey || '').trim()
  c.voice.fishReferenceId = String(c.voice.fishReferenceId || '').trim()
  if (!['voxcpm', 'auto', 'edge', 'windows', 'cosyvoice', 'gptsovits', 'http', 'volcano', 'breeze', 'minimax', 'fish-free'].includes(c.voice.engine)) c.voice.engine = 'voxcpm'
  if (!isObj(c.voice.voxcpm)) c.voice.voxcpm = structuredClone(DEFAULTS.voice.voxcpm)
  c.voice.voxcpm.apiOrigin = String(c.voice.voxcpm.apiOrigin ?? DEFAULTS.voice.voxcpm.apiOrigin).trim() || DEFAULTS.voice.voxcpm.apiOrigin
  c.voice.voxcpm.referenceAudio = String(c.voice.voxcpm.referenceAudio || '').trim()
  c.voice.voxcpm.transcript =
    typeof c.voice.voxcpm.transcript === 'string' && c.voice.voxcpm.transcript.trim()
      ? c.voice.voxcpm.transcript.trim()
      : DEFAULTS.voice.voxcpm.transcript
  c.voice.songVoice = String(c.voice.songVoice || '').slice(0, 120)
  c.voice.songPitch = Math.max(-24, Math.min(24, Math.round(Number(c.voice.songPitch) || 0)))
  c.voice.cosyvoice.sampleRate = num(c.voice.cosyvoice.sampleRate, 22050, 8000, 48000)
  if (!['sft', 'instruct'].includes(c.voice.cosyvoice.mode)) c.voice.cosyvoice.mode = 'sft'
  // edge-tts 的语速 / 音调：只认 ±N% 和 ±NHz，写着玩的回落默认值，超范围的夹回来。
  // ⚠ 0 也必须带符号：面板的选项是 '+0%' / '+0Hz'，少了正号既对不上下拉框，
  //   又会让 `rate !== '+0%'` 成立、把 --rate=0% 传给 edge-tts（它会直接报错）。
  const signed = (n, unit) => (n < 0 ? '-' : '+') + Math.abs(n) + unit
  const pct = /^([+-]?\d{1,3})\s*%$/.exec(String(c.voice.rate || '').trim())
  c.voice.rate = signed(pct ? Math.max(-50, Math.min(50, Number(pct[1]))) : 0, '%')
  const hz = /^([+-]?\d{1,3})\s*Hz$/i.exec(String(c.voice.pitch || '').trim())
  c.voice.pitch = signed(hz ? Math.max(-80, Math.min(80, Number(hz[1]))) : 0, 'Hz')
  c.imageGen.fallbackEnabled = bool(c.imageGen.fallbackEnabled, false)
  c.imageGen.fallbacks = (Array.isArray(c.imageGen.fallbacks) ? c.imageGen.fallbacks : []).map(e => ({ id: String(e?.id || '').slice(0, 100), provider: String(e?.provider || 'openai'), baseUrl: String(e?.baseUrl || '').trim(), apiKey: String(e?.apiKey || ''), model: String(e?.model || '').trim() })).filter(e => e.id)
  c.imageGen.enabled = bool(c.imageGen.enabled, false)
  // 手工改配置文件 / 从旧版复制过来时，常见前后空格和换行：不归一化会让「看起来填了」的地址或
  // 模型名实际带空白，请求失败又很难查。Key 也去掉换行与首尾空格（不改变可见字符）。
  c.imageGen.baseUrl = String(c.imageGen.baseUrl || '').trim().slice(0, 500)
  c.imageGen.model = String(c.imageGen.model || '').trim().slice(0, 200)
  c.imageGen.apiKey = String(c.imageGen.apiKey || '').trim().slice(0, 500)
  c.imageGen.stylePrompt = String(c.imageGen.stylePrompt || '').trim().slice(0, 500)
  c.imageGen.ownerOnly = bool(c.imageGen.ownerOnly, true)
  c.imageGen.seeOwn = bool(c.imageGen.seeOwn, true)
  c.imageGen.img2img = bool(c.imageGen.img2img, true)
  c.imageGen.allowGif = bool(c.imageGen.allowGif, false)
  if (!/^\d{3,4}x\d{3,4}$/.test(String(c.imageGen.size))) c.imageGen.size = '1024x1024'
  c.imageGen.galleryShown = Math.min(50, Math.max(1, Math.round(Number(c.imageGen.galleryShown) || 20)))
  c.imageGen.shape = ['her', 'square', 'portrait', 'landscape', 'wide'].includes(c.imageGen.shape) ? c.imageGen.shape : 'her'
  // 生视频：接口选择 + 三种接口各自的参数
  if (!isObj(c.video)) c.video = structuredClone(DEFAULTS.video)
  if (!['local', 'minimax', 'custom'].includes(c.video.provider)) c.video.provider = 'local'
  c.video.confirm = bool(c.video.confirm, true)
  c.video.enhance = bool(c.video.enhance, true)
  c.video.selfView = bool(c.video.selfView, true)
  if (!isObj(c.video.minimax)) c.video.minimax = structuredClone(DEFAULTS.video.minimax)
  if (!isObj(c.video.custom)) c.video.custom = structuredClone(DEFAULTS.video.custom)
  if (!['MiniMax-H3', 'MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max'].includes(c.video.minimax.model)) c.video.minimax.model = 'MiniMax-H3'
  if (!['480P', '768P', '2K'].includes(c.video.minimax.resolution)) c.video.minimax.resolution = '768P'
  if (c.video.minimax.model !== 'MiniMax-H3' && c.video.minimax.resolution === '2K') c.video.minimax.resolution = '768P'
  if (!['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', 'adaptive'].includes(c.video.minimax.ratio)) c.video.minimax.ratio = '16:9'
  c.video.minimax.duration = num(c.video.minimax.duration, 5, 4, 15)
  c.video.minimax.pollMs = num(c.video.minimax.pollMs, 5000, 1000, 60000)
  c.video.minimax.apiKey = String(c.video.minimax.apiKey || '').trim()
  c.video.minimax.baseUrl = String(c.video.minimax.baseUrl || '').trim() || 'https://api.minimax.cn'
  c.video.custom.createUrl = String(c.video.custom.createUrl || '').trim()
  c.video.custom.queryUrl = String(c.video.custom.queryUrl || '').trim()
  c.video.custom.createMethod = String(c.video.custom.createMethod || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST'
  c.video.custom.pollMs = num(c.video.custom.pollMs, 5000, 1000, 60000)
  for (const k of ['taskIdPath', 'statusPath', 'successValue', 'failValue', 'urlPath']) {
    c.video.custom[k] = String(c.video.custom[k] || '').trim() || DEFAULTS.video.custom[k]
  }

  // provider：custom = 自己填接口（GET/POST + 自定义参数），minimax = MiniMax H3 Image，其它按 OpenAI 兼容
  c.imageGen.provider = ['custom', 'codex', 'minimax'].includes(c.imageGen.provider) ? c.imageGen.provider : 'openai'
  // 「服务地址」下拉的用户自添地址：{ name, url }；只要 http(s) 链接，按地址去重，最多 20 条
  // （官方推荐的赞助商地址固定第一项，不存这里；旧版只存字符串的自动用域名当名字）
  c.imageGen.baseUrlOptions = (Array.isArray(c.imageGen.baseUrlOptions) ? c.imageGen.baseUrlOptions : [])
    .map((o) => typeof o === 'string' ? { name: '', url: o } : { name: String((o && o.name) || '').trim().slice(0, 60), url: String((o && o.url) || '').trim().slice(0, 500) })
    .filter((o) => /^https?:\/\//.test(o.url) && o.url !== 'https://ntmd.cn/v1')
    .map((o) => { if (o.name) return o; try { return { ...o, name: new URL(o.url).hostname } } catch { return { ...o, name: o.url } } })
    .filter((o, i, a) => a.findIndex((x) => x.url === o.url) === i)
    .slice(0, 20)
  if (!isObj(c.imageGen.codex)) c.imageGen.codex = { ...DEFAULTS.imageGen.codex }
  const igx = c.imageGen.codex
  // 只校验格式，不再按固定白名单改写：预设之外的合法模型名要原样保留，
  // 服务端到底支不支持由实际请求结果说话（静默换成别的模型比报错更难查）。
  igx.model = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(String(igx.model || '').trim())
    ? String(igx.model).trim() : DEFAULTS.imageGen.codex.model
  igx.quality = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(igx.quality) ? igx.quality : 'auto'
  igx.background = ['auto', 'transparent', 'opaque'].includes(igx.background) ? igx.background : 'auto'
  if (!c.imageGen.custom || typeof c.imageGen.custom !== 'object') c.imageGen.custom = { ...DEFAULTS.imageGen.custom }
  if (!isObj(c.imageGen.minimax || null)) c.imageGen.minimax = structuredClone(DEFAULTS.imageGen.minimax)
  const igm = c.imageGen.minimax
  igm.apiKey = String(igm.apiKey || '').trim().slice(0, 400)
  // 允许按 OpenAI 习惯填到 /v1；内部拼接口时只保留一个版本前缀（/v1/images/...）。
  igm.baseUrl = String(igm.baseUrl || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '').slice(0, 400) || DEFAULTS.imageGen.minimax.baseUrl
  igm.model = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'].includes(String(igm.model)) ? String(igm.model) : DEFAULTS.imageGen.minimax.model
  igm.n = num(igm.n, 1, 1, 10)
  igm.area = ['1K', '2K', '4K'].includes(String(igm.area)) ? String(igm.area) : DEFAULTS.imageGen.minimax.area
  igm.enhance = bool(igm.enhance, true)
  const igc = c.imageGen.custom
  igc.method = String(igc.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET'
  igc.bodyType = igc.bodyType === 'form' ? 'form' : 'json'
  igc.url = String(igc.url || '').trim().slice(0, 2000)
  igc.responsePath = String(igc.responsePath || '').trim().slice(0, 200)
  igc.params = (Array.isArray(igc.params) ? igc.params : [])
    .map((p) => ({ key: String((p && p.key) || '').trim().slice(0, 60), value: String(p && p.value != null ? p.value : '').slice(0, 500) }))
    .filter((p) => p.key)
    .slice(0, 30)

  c.song.enabled = bool(c.song.enabled, false)
  c.song.ownerOnly = bool(c.song.ownerOnly, true)
  c.song.pitch = num(c.song.pitch, 0, -24, 24)
  c.song.autoPitch = bool(c.song.autoPitch, true)
  if (!['female', 'male'].includes(c.song.selfVoice)) c.song.selfVoice = 'female'
  c.song.maxVoiceSec = num(c.song.maxVoiceSec, 120, 1, BIG)
  c.song.vocalVolume = num(c.song.vocalVolume, 1, 0, 10)
  c.song.instVolume = num(c.song.instVolume, 0.8, 0, 10)
  if (!['auto', 'head'].includes(c.song.clipStart)) c.song.clipStart = 'auto'
  if (!['auto', 'cn', 'off'].includes(c.song.pypiMirror)) c.song.pypiMirror = 'auto'
  c.song.root = String(c.song.root || '').trim()
  // 云备份：owner/repo 去空格，令牌按密钥处理（SECRETS 里有登记）。
  // owner/repo 只留 URL 白名单字符（@ : / ? # 空格等能改语义的直接去掉，push 时还有白名单硬校验兜底）；
  // branch 拒 .. 与 - 开头，防 refspec/选项注入。
  if (!isObj(c.backup)) c.backup = structuredClone(DEFAULTS.backup)
  if (!isObj(c.backup.remote)) c.backup.remote = { ...DEFAULTS.backup.remote }
  const br = c.backup.remote
  br.enabled = bool(br.enabled, false)
  br.owner = String(br.owner || '').trim().replace(/^https?:\/\//i, '').replace(/^gitee\.com\//i, '').split(/[/?]/)[0].replace(/\.git$/, '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 100)
  br.repo = String(br.repo || '').trim().replace(/\.git$/, '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 100)
  br.token = String(br.token || '').trim()
  br.branch = String(br.branch || '').trim().replace(/^refs\/heads\//, '').replace(/[^A-Za-z0-9._/-]/g, '').replace(/^[.\-]+/, '').replace(/\.\.+/g, '.').slice(0, 100) || 'master'
  br.time = hhmm(br.time, '03:30')
  br.keep = Math.round(num(br.keep, 7, 1, 365))
  br.autoCreate = bool(br.autoCreate, true)
  br.forceOverwrite = bool(br.forceOverwrite, false)
  if (!isObj(c.modules)) c.modules = {}
  c.modules[sandboxAdapterId] = {
    ...(isObj(c.modules[sandboxAdapterId]) ? c.modules[sandboxAdapterId] : {}),
    enabled: true,
  }
  for (const [id, m] of Object.entries(c.modules)) {
    if (!isObj(m)) { delete c.modules[id]; continue }
    m.enabled = bool(m.enabled, true)
    m.useBuiltin = bool(m.useBuiltin, false)
  }
  if (!isObj(c.ext)) c.ext = {}
  const previousPython = c.ext.autotelic?.pythonBin
  if (typeof previousPython === 'string') {
    if (previousPython.trim() && c.ext.python?.executable === undefined) {
      c.ext.python = { ...c.ext.python, executable: previousPython.trim() }
    }
    delete c.ext.autotelic.pythonBin
  }
  const satori = c.ext['adapter-satori']
  if (isObj(satori)) {
    const migrate = (settings, botId, inherited = '') => {
      if (!isObj(settings)) return
      if (LEGACY_SATORI_PLATFORMS.includes(String(settings.platform))) settings.platform = 'satori'
      const platform = String(settings.platform || inherited)
      if (!['satori', 'qq'].includes(platform)) return
      for (const row of [...c.owners, ...(c.persona.bindings || [])]) {
        if (row.botId === botId && (LEGACY_SATORI_PLATFORMS.includes(row.platform) || ['satori', 'qq'].includes(row.platform))) row.platform = platform
      }
    }
    migrate(satori, 'adapter-satori')
    for (const instance of Array.isArray(satori.instances) ? satori.instances : []) {
      migrate(instance?.config, 'adapter-satori@' + instance?.id, String(satori.platform || ''))
    }
    c.owners = ownersOf(c)
  }
  const outbound = c.ext['outbound-filter']
  if (isObj(outbound) && usesPreviousDefaultPatterns(outbound.patterns)) delete outbound.patterns
  if (isObj(outbound) && Array.isArray(outbound.keywords)) {
    const literals = outbound.keywords.filter((word): word is string => typeof word === 'string' && Boolean(word.trim()))
      .map(word => word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    if (literals.length) outbound.patterns = [...new Set([...(Array.isArray(outbound.patterns) ? outbound.patterns : defaultPatterns), ...literals])]
    delete outbound.keywords
  }
  for (const k of Object.keys(c.ext)) if (!isObj(c.ext[k])) delete c.ext[k] // 传 null = 删掉这个模块的设置
  c.botOverrides = normalizeBotOverrides(c.botOverrides)
  c.safeMode = bool(c.safeMode, false)
  c.bridge.dshTools = bool(c.bridge.dshTools, false)
  c.bridge.http = bool(c.bridge.http, false)
  c.bridge.token = String(c.bridge.token || '')
  if (!['whitelist', 'owner'].includes(c.bridge.allowTargets)) c.bridge.allowTargets = 'whitelist'
  c.chatRooms = normalizeRoomSettings(c.chatRooms)
  return c
}
