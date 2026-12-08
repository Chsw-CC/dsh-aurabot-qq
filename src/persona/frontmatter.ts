export interface PersonaFrontMatter {
  id: string
  name: string
  description: string
  tags: string[]
  wakeWords: string[]
  interests: string[]
  referenceImages: string[]
  minRelevance?: number
  minRecentMessages?: number
  activeWindowSec?: number
  body: string
}

export interface SerializePersonaInput {
  id?: string
  name?: string
  description?: string
  tags?: readonly string[] | string
  wakeWords?: readonly string[] | string
  interests?: readonly string[] | string
  referenceImages?: readonly string[] | string
  minRelevance?: number | string
  minRecentMessages?: number | string
  activeWindowSec?: number | string
  body: string
}

export type ImportPersonaResult =
  | {
      ok: true
      id: string
      name: string
      description: string
      tags: string[]
      wakeWords: string[]
      interests: string[]
      referenceImages: string[]
      minRelevance?: number
      minRecentMessages?: number
      activeWindowSec?: number
      body: string
      hasFrontMatter: boolean
    }
  | {
      ok: false
      error: string
    }

const RESERVED_PERSONA_IDS = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const VALID_PERSONA_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/

export function isValidPersonaId(id: string): boolean {
  const trimmed = String(id || '').trim()
  return VALID_PERSONA_ID_RE.test(trimmed) && !RESERVED_PERSONA_IDS.test(trimmed)
}

function stripQuotes(value: string): string {
  const trimmed = value.trim()
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

/** 规范化标签 / 唤醒词列表：去首尾空格、过滤空项、按原顺序去重。 */
export function normalizePersonaList(raw: unknown): string[] {
  let items: string[] = []
  if (Array.isArray(raw)) {
    items = raw.map((item) => stripQuotes(String(item ?? '')))
  } else if (typeof raw === 'string') {
    const unwrapped = raw.trim().replace(/^\[/, '').replace(/\]$/, '')
    items = unwrapped.split(/[,，\r\n]+/).map((item) => stripQuotes(item))
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    if (!item || seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

export const MAX_REFERENCE_IMAGES = 8

/** 规范化人设参考图 URL 列表：支持 JSON 字符串数组、YAML 列表或逗号/换行分隔，仅保留有效 http(s) URL，去重并限制最多 8 张。 */
export function normalizeReferenceImages(raw: unknown): string[] {
  let items: string[] = []
  if (Array.isArray(raw)) {
    items = raw.map((item) => stripQuotes(String(item ?? '')))
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          items = parsed.map((item) => stripQuotes(String(item ?? '')))
        }
      } catch {
        const unwrapped = trimmed.slice(1, -1)
        items = unwrapped.split(/[,，\r\n]+/).map((item) => stripQuotes(item))
      }
    } else {
      items = trimmed.split(/[,，\r\n]+/).map((item) => stripQuotes(item))
    }
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    if (!item || seen.has(item)) continue
    try {
      const url = new URL(item)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue
      const href = url.href
      if (seen.has(href)) continue
      seen.add(href)
      out.push(href)
      if (out.length >= MAX_REFERENCE_IMAGES) break
    } catch {
      continue
    }
  }
  return out
}

export function normalizeMinRelevance(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const text = typeof raw === 'string' ? stripQuotes(raw) : String(raw)
  if (!text) return undefined
  const isPercent = text.endsWith('%')
  const num = Number(isPercent ? text.slice(0, -1).trim() : text)
  if (!Number.isFinite(num)) return undefined
  const ratio = isPercent ? num / 100 : num
  return Math.round(Math.max(0, Math.min(1, ratio)) * 100) / 100
}

export function normalizeMinRecentMessages(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const text = typeof raw === 'string' ? stripQuotes(raw) : String(raw)
  if (!text) return undefined
  const num = Number(text)
  if (!Number.isFinite(num)) return undefined
  return Math.max(0, Math.min(9999, Math.round(num)))
}

export function normalizeActiveWindowSec(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const text = typeof raw === 'string' ? stripQuotes(raw) : String(raw)
  if (!text) return undefined
  const num = Number(text)
  if (!Number.isFinite(num)) return undefined
  return Math.max(30, Math.min(86400, Math.round(num)))
}

/** 解析人格卡 Markdown front matter 与正文（前后端共用纯函数）。 */
export function parsePersonaFrontMatter(id: string, raw: string): PersonaFrontMatter {
  let text = String(raw || '').replace(/^\uFEFF/, '')
  const meta: Omit<PersonaFrontMatter, 'body'> = {
    id,
    name: id,
    description: '',
    tags: [],
    wakeWords: [],
    interests: [],
    referenceImages: [],
  }
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (match) {
    let listField: 'tags' | 'wakeWords' | 'interests' | 'referenceImages' | null = null
    const collected: Record<'tags' | 'wakeWords' | 'interests' | 'referenceImages', string[]> = {
      tags: [],
      wakeWords: [],
      interests: [],
      referenceImages: [],
    }
    for (const line of match[1].split(/\r?\n/)) {
      const listItem = listField ? line.match(/^\s*-\s*(.+)$/) : null
      if (listField && listItem) {
        collected[listField].push(listItem[1])
        continue
      }
      const kv = line.match(/^(\w+):\s*(.*)$/)
      if (!kv) {
        listField = null
        continue
      }
      const [, key, rawValue] = kv
      listField = null
      if (key === 'name') {
        meta.name = stripQuotes(rawValue) || id
      } else if (key === 'description') {
        meta.description = stripQuotes(rawValue)
      } else if (key === 'tags' || key === 'wakeWords' || key === 'interests' || key === 'referenceImages') {
        const trimmed = rawValue.trim()
        if (!trimmed) {
          listField = key
          collected[key] = []
        } else {
          collected[key] = key === 'referenceImages' ? normalizeReferenceImages(trimmed) : normalizePersonaList(trimmed)
        }
      } else if (key === 'minRelevance') {
        const parsed = normalizeMinRelevance(rawValue)
        if (parsed !== undefined) meta.minRelevance = parsed
      } else if (key === 'minRecentMessages') {
        const parsed = normalizeMinRecentMessages(rawValue)
        if (parsed !== undefined) meta.minRecentMessages = parsed
      } else if (key === 'activeWindowSec') {
        const parsed = normalizeActiveWindowSec(rawValue)
        if (parsed !== undefined) meta.activeWindowSec = parsed
      }
    }
    meta.tags = normalizePersonaList(collected.tags)
    meta.wakeWords = normalizePersonaList(collected.wakeWords)
    meta.interests = normalizePersonaList(collected.interests)
    meta.referenceImages = normalizeReferenceImages(collected.referenceImages)
    text = text.slice(match[0].length)
  }
  return { ...meta, body: text.trim() }
}

/** 将人格卡元数据与正文序列化为标准 Markdown（前后端共用纯函数）。 */
export function serializePersonaFrontMatter({
  id = '',
  name,
  description,
  tags,
  wakeWords,
  interests,
  referenceImages,
  minRelevance,
  minRecentMessages,
  activeWindowSec,
  body,
}: SerializePersonaInput): string {
  const safeName = String(name || id).replace(/[\r\n]+/g, ' ').trim() || id
  const safeDesc = String(description || '').replace(/[\r\n]+/g, ' ').trim()
  const cleanTags = normalizePersonaList(tags)
  const cleanWakeWords = normalizePersonaList(wakeWords)
  const cleanInterests = normalizePersonaList(interests)
  const cleanReferenceImages = normalizeReferenceImages(referenceImages)
  const cleanMinRelevance = normalizeMinRelevance(minRelevance)
  const cleanMinRecentMessages = normalizeMinRecentMessages(minRecentMessages)
  const cleanActiveWindowSec = normalizeActiveWindowSec(activeWindowSec)
  const lines = [`name: ${safeName}`]
  if (safeDesc) lines.push(`description: ${safeDesc}`)
  lines.push(`tags: [${cleanTags.join(', ')}]`)
  if (cleanWakeWords.length) lines.push(`wakeWords: [${cleanWakeWords.join(', ')}]`)
  if (cleanInterests.length) lines.push(`interests: [${cleanInterests.join(', ')}]`)
  if (cleanMinRelevance !== undefined) lines.push(`minRelevance: ${cleanMinRelevance}`)
  if (cleanMinRecentMessages !== undefined) lines.push(`minRecentMessages: ${cleanMinRecentMessages}`)
  if (cleanActiveWindowSec !== undefined) lines.push(`activeWindowSec: ${cleanActiveWindowSec}`)
  if (cleanReferenceImages.length) {
    lines.push(`referenceImages: [${cleanReferenceImages.map((url) => JSON.stringify(url)).join(', ')}]`)
  }
  return `---\n${lines.join('\n')}\n---\n\n${String(body || '').trim()}\n`
}

function deriveImportId(baseName: string): string {
  const slug = String(baseName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  if (slug && isValidPersonaId(slug)) return slug
  return 'persona-' + Date.now().toString(36)
}

function validateFrontMatterBlock(block: string): string | null {
  let inList = false
  const lines = block.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (/^\s*-\s+/.test(line)) {
      if (!inList) {
        return `导入失败：front matter 格式错误（第 ${index + 1} 行列表项缺少所属字段）`
      }
      continue
    }
    const kv = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/)
    if (!kv) {
      return `导入失败：front matter 格式错误（第 ${index + 1} 行无法解析）`
    }
    const rawValue = kv[2].trim()
    if ((rawValue.startsWith('[') && !rawValue.endsWith(']')) || (!rawValue.startsWith('[') && rawValue.endsWith(']'))) {
      return `导入失败：front matter 格式错误（第 ${index + 1} 行方括号未闭合）`
    }
    inList = rawValue === ''
  }
  return null
}

/** 解析导入的 Markdown 人格卡，包含空文件、空正文与 front matter 格式校验（前后端共用纯函数）。 */
export function parseImportedPersonaMarkdown(fileName: string, rawText: string): ImportPersonaResult {
  const text = String(rawText ?? '').replace(/^\uFEFF/, '')
  if (!text.trim()) {
    return { ok: false, error: '导入失败：Markdown 文件为空' }
  }
  const cleanBaseName = String(fileName || '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.(?:md|markdown)$/i, '')
    .trim()

  const startsWithFence = /^---[ \t]*(?:\r?\n|$)/.test(text)
  let hasFrontMatter = false
  if (startsWithFence) {
    const match = text.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
    if (!match) {
      return { ok: false, error: '导入失败：front matter 格式错误（缺少结束分隔线 ---）' }
    }
    const validationError = validateFrontMatterBlock(match[1])
    if (validationError) return { ok: false, error: validationError }
    hasFrontMatter = true
  }

  const parsed = parsePersonaFrontMatter('', text)
  if (!parsed.body.trim()) {
    return { ok: false, error: '导入失败：人格正文为空' }
  }

  const id = deriveImportId(cleanBaseName)
  const name = hasFrontMatter
    ? parsed.name.trim() || cleanBaseName || '导入人格'
    : cleanBaseName || '导入人格'

  return {
    ok: true,
    id,
    name,
    description: hasFrontMatter ? parsed.description : '',
    tags: hasFrontMatter ? parsed.tags : [],
    wakeWords: hasFrontMatter ? parsed.wakeWords : [],
    interests: hasFrontMatter ? parsed.interests : [],
    referenceImages: hasFrontMatter ? parsed.referenceImages : [],
    ...(hasFrontMatter && parsed.minRelevance !== undefined ? { minRelevance: parsed.minRelevance } : {}),
    ...(hasFrontMatter && parsed.minRecentMessages !== undefined ? { minRecentMessages: parsed.minRecentMessages } : {}),
    ...(hasFrontMatter && parsed.activeWindowSec !== undefined ? { activeWindowSec: parsed.activeWindowSec } : {}),
    body: parsed.body,
    hasFrontMatter,
  }
}
