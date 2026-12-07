type DeriveEmotionVectorOptions = Partial<Record<'vector' | 'at' | 'boost' | 'halfLifeHours' | 'now' | 'emotions', any>>

export const MAX_EMOTIONS = 24

/** 键名格式：小写字母开头，1~24 位，允许数字、下划线与短横线（允许单字母，用户可能就想叫「a」）。 */
export const EMOTION_KEY_RE = /^[a-z][a-z0-9_-]{0,23}$/

/**
 * 出厂五项主情绪态（搭配一维 0~100 心情分使用）。
 */
export const DEFAULT_EMOTIONS = Object.freeze([
  Object.freeze({ key: 'happy', label: '开心', icon: '😄', valence: 0.8, arousal: 0.8 }),
  Object.freeze({ key: 'warm', label: '亲近', icon: '🥰', valence: 0.7, arousal: 0.4 }),
  Object.freeze({ key: 'calm', label: '平静', icon: '😊', valence: 0.1, arousal: 0.3 }),
  Object.freeze({ key: 'down', label: '低落', icon: '😔', valence: -0.6, arousal: 0.25 }),
  Object.freeze({ key: 'annoyed', label: '烦躁', icon: '😠', valence: -0.7, arousal: 0.75 }),
])

const EMOTION_ALIASES: Record<string, string> = {
  curious: 'happy',
  excited: 'happy',
  amused: 'happy',
  proud: 'happy',
  affectionate: 'warm',
  content: 'calm',
  bored: 'calm',
  lonely: 'down',
  worried: 'down',
  envious: 'annoyed',
  angry: 'annoyed',
  sad: 'down',
}

/** 出厂十项的深拷贝：调用方要改（面板编辑、归一化）时不能污染冻结常量。 */
export function defaultEmotions() {
  return DEFAULT_EMOTIONS.map((item) => ({ ...item }))
}

const clamp = (v, lo, hi, fallback = 0) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(hi, Math.max(lo, n))
}

/** 标签：去掉控制字符与多余空白，最多 8 个字（面板一行放得下）。 */
function cleanLabel(raw, fallback = '') {
  const text = String(raw ?? '')
    // 控制字符、零宽字符与换行会让面板与提示词都变脏
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return Array.from(text).slice(0, 8).join('') || fallback
}

/** 图标：最多两个码位（emoji 常带变体选择符），非 emoji 的内容原样截断也不会崩。 */
function cleanIcon(raw) {
  return Array.from(String(raw ?? '').replace(/\s+/g, '')).slice(0, 2).join('')
}

/** 没配图标时的兜底。 */
export const FALLBACK_EMOTION_ICON = '💭'

/**
 * 把配置里的心情项归一化成可用列表。
 * 坏项（缺键、键格式不对、重复键、非对象）直接丢弃；一条都不剩时回落到出厂十项——
 * 宁可让用户回到默认，也不能让「一个心情项都没有」把心情功能整块废掉。
 */
export function normalizeEmotions(raw) {
  const list = Array.isArray(raw) ? raw : []
  const out = []
  const seen = new Set()
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const key = String(item.key ?? '').trim().toLowerCase()
    if (!EMOTION_KEY_RE.test(key) || seen.has(key)) continue
    seen.add(key)
    out.push({
      key,
      label: cleanLabel(item.label, key),
      icon: cleanIcon(item.icon),
      // 新加的项没写倾向时给「中性偏弱」，不至于让提示词的强弱措辞变成空
      valence: clamp(item.valence, -1, 1, 0.2),
      arousal: clamp(item.arousal, 0, 1, 0.5),
    })
    if (out.length >= MAX_EMOTIONS) break
  }
  return out.length ? out : defaultEmotions()
}

/** 键集合：给「这个键还认不认」这类判断用。 */
export function emotionKeys(emotions) {
  return new Set(normalizeEmotions(emotions).map((item) => item.key))
}

/** 键 → 心情项。 */
export function emotionMap(emotions) {
  const map = new Map()
  for (const item of normalizeEmotions(emotions)) map.set(item.key, item)
  return map
}

/** 键 → 标签（目的引擎的 EMOTION_LABELS 兼容层用）。 */
export function emotionLabels(emotions) {
  const labels: Record<string, any> = {}
  for (const item of normalizeEmotions(emotions)) labels[item.key] = item.label
  return labels
}

/** 键 → { valence, arousal }。 */
export function emotionProfiles(emotions) {
  const profiles: Record<string, any> = {}
  for (const item of normalizeEmotions(emotions)) profiles[item.key] = { valence: item.valence, arousal: item.arousal }
  return profiles
}

/**
 * 取某个键的二维画像；未知键回中性偏弱。
 * 与原 engine.js 的 emotionProfile() 同语义（未知 → { valence: 0, arousal: 0.4 }）。
 */
export function profileOf(emotions, key) {
  const map = emotionMap(emotions)
  const direct = map.get(String(key || ''))
  if (direct) return { valence: direct.valence, arousal: direct.arousal }
  const resolved = resolveEmotion(emotions, key)
  const item = resolved ? map.get(resolved) : undefined
  return item ? { valence: item.valence, arousal: item.arousal } : { valence: 0, arousal: 0.4 }
}

/**
 * 把「引擎内部写死的情绪键」映射到用户配置里真实存在的键。
 *
 * 背景：目的引擎的情绪来源里有一部分是写死的（需要→情绪表、关键词判定），
 * 用户删掉某一项之后那些键就不在配置里了。与其让它变成空字符串（提示词少半句话），
 * 不如按 valence/arousal 找最接近的一项——用户删掉「无聊」时，「有点闷」映射到「平静」也说得通。
 */
export function resolveEmotion(emotions, key) {
  const list = normalizeEmotions(emotions)
  const want = String(key || '').trim()
  if (!want) return ''
  const lowered = want.toLowerCase()
  const exact = list.find((item) => item.key === lowered || item.label === want)
  if (exact) return exact.key
  const aliasKey = EMOTION_ALIASES[lowered]
  if (aliasKey) {
    const aliased = list.find((item) => item.key === aliasKey)
    if (aliased) return aliased.key
  }
  const target = (DEFAULT_EMOTIONS.find((item) => item.key === (aliasKey || lowered)) || {}).valence !== undefined
    ? DEFAULT_EMOTIONS.find((item) => item.key === (aliasKey || lowered))
    : null
  if (!target || !list.length) return ''
  let best = ''
  let bestScore = Infinity
  for (const item of list) {
    // 正负方向差得越多越不像；强弱差按一半权重算
    const score = Math.abs(item.valence - target.valence) + Math.abs(item.arousal - target.arousal) * 0.5
    if (score < bestScore) { bestScore = score; best = item.key }
  }
  return best
}

/** 向量归一化：只认配置里现存的键，每维钳到 0~1；未知键丢弃（用户删项后旧向量自然瘦下来）。 */
export function normalizeEmotionVector(raw, emotions) {
  const out: Record<string, any> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const item of normalizeEmotions(emotions)) {
    const v = Number(raw[item.key])
    if (Number.isFinite(v)) out[item.key] = clamp(v, 0, 1, 0)
  }
  return out
}

const HOUR = 3600_000

/** 先按半衰期衰减上一轮的心情向量，再按 boost 的权重调整触发项。 */
export function deriveEmotionVector({
  vector = {},
  at = 0,
  boost = null,
  halfLifeHours = 6,
  now = Date.now(),
  emotions = DEFAULT_EMOTIONS,
} : DeriveEmotionVectorOptions = {}) {
  const next = normalizeEmotionVector(vector, emotions)
  const last = Number(at) || 0
  // 最长只认 72 小时：隔了很久才跑一次时，别把「三天前的兴奋」按精确公式留一点点，
  // 直接当成已经淡完了（与旧 deriveMoods 的上限一致）。
  const hours = last > 0 ? Math.min(72, Math.max(0, (now - last) / HOUR)) : 0
  const decay = Math.pow(0.5, hours / Math.max(0.1, Number(halfLifeHours) || 6))
  for (const key of Object.keys(next)) next[key] = clamp(next[key] * decay, 0, 1, 0)
  const boosts = []
  if (typeof boost === 'string') boosts.push([boost, 0.45])
  else if (Array.isArray(boost)) for (const key of boost) boosts.push([String(key), 0.45])
  else if (boost && typeof boost === 'object') for (const [key, value] of Object.entries(boost)) boosts.push([String(key), value])
  const known = emotionKeys(emotions)
  for (const [rawKey, rawWeight] of boosts) {
    const key = resolveEmotion(emotions, rawKey)
    if (!key || !known.has(key)) continue
    // 抬升权重钳在 0~1：一次抬满就是「满格」，多次叠加也不会超过 1
    const weight = clamp(rawWeight, 0, 1, 0.45)
    if (!weight) continue
    next[key] = clamp((next[key] || 0) + weight, 0, 1, 0)
  }
  return { vector: next, at: now }
}

/**
 * 现在最强的那一项（面板摘要、状态行用）。
 * 全部低于 min 时返回 null——「没什么心情」也是一种状态，不要硬报一个 0.01 的项。
 */
export function topEmotion(vector, emotions, min = 0.02) {
  const list = normalizeEmotions(emotions)
  const normalized = normalizeEmotionVector(vector, list)
  let best = null
  for (const item of list) {
    const value = normalized[item.key] || 0
    if (value < min) continue
    if (!best || value > best.value) best = { key: item.key, label: item.label, icon: item.icon || FALLBACK_EMOTION_ICON, value }
  }
  return best
}
