import { codeRanges, insideCode } from './tool-ranges.ts'

export interface ParsedMoodTag {
  delta: number
  mood: string
  reason: string
}

const MOOD_TAG_RE = /<mood\b([^<>]*?)\/?>(?:\s*<\/mood>)?/gi
const ATTR_RE = /([a-zA-Z_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of raw.matchAll(ATTR_RE)) {
    const key = String(match[1] || '').toLowerCase()
    const val = match[2] ?? match[3] ?? match[4] ?? ''
    if (key) attrs[key] = val.trim()
  }
  return attrs
}

/**
 * 从主模型原始回复中提取最后一个有效 `<mood ... />` 内联标记（忽略代码块内的字面量）。
 * 支持示例：`<mood delta="+4" mood="happy" reason="被夸开心" />`
 */
export function parseMoodTag(raw: string): ParsedMoodTag | null {
  const text = String(raw || '')
  if (!/<mood\b/i.test(text)) return null
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  let last: ParsedMoodTag | null = null
  for (const match of text.matchAll(MOOD_TAG_RE)) {
    const start = match.index ?? 0
    if (insideCode(ranges, start, start + match[0].length)) continue
    const attrs = parseAttrs(match[1] || '')
    const rawDelta = attrs.delta ?? attrs.d ?? attrs.v ?? '0'
    const parsedDelta = Number(rawDelta)
    const delta = Number.isFinite(parsedDelta)
      ? Math.max(-15, Math.min(15, Math.round(parsedDelta)))
      : 0
    const mood = String(attrs.mood ?? attrs.emotion ?? attrs.state ?? '').trim()
    const reason = String(attrs.reason ?? attrs.note ?? '').trim().slice(0, 40)
    if (delta === 0 && !mood && !reason) continue
    last = { delta, mood, reason }
  }
  return last
}

/** 剥离正文里的 `<mood ... />` 内部标记，防止泄露给聊天平台（保留代码块内字面量）。 */
export function stripMoodTags(raw: string): string {
  const text = String(raw || '')
  if (!/<mood\b/i.test(text)) return text
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  return text.replace(MOOD_TAG_RE, (tag, _attrs, offset) =>
    insideCode(ranges, offset, offset + tag.length) ? tag : '',
  )
}
