import { codeRanges, insideCode } from './tool-ranges.ts'

export interface ParsedAffinityTag {
  userId: string
  delta: number
  reason: string
}

const AFFINITY_TAG_RE = /<affinity\b([^<>]*?)\/?>(?:\s*<\/affinity>)?/gi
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
 * 从主模型原始回复中提取所有有效 `<affinity ... />` 内联标记（忽略代码块内的字面量）。
 * 支持示例：`<affinity userId="12345" delta="+3" reason="帮了忙很贴心" />`
 */
export function parseAffinityTags(raw: string): ParsedAffinityTag[] {
  const text = String(raw || '')
  if (!/<affinity\b/i.test(text)) return []
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  const out: ParsedAffinityTag[] = []
  for (const match of text.matchAll(AFFINITY_TAG_RE)) {
    const start = match.index ?? 0
    if (insideCode(ranges, start, start + match[0].length)) continue
    const attrs = parseAttrs(match[1] || '')
    const rawDelta = attrs.delta ?? attrs.d ?? attrs.v ?? '0'
    const parsedDelta = Number(rawDelta)
    if (!Number.isFinite(parsedDelta)) continue
    const delta = Math.max(-15, Math.min(15, Math.round(parsedDelta * 10) / 10))
    if (delta === 0) continue
    const userId = String(attrs.userid ?? attrs.uid ?? attrs.qq ?? attrs.user ?? '').trim()
    const reason = String(attrs.reason ?? attrs.note ?? '').trim().slice(0, 60)
    out.push({ userId, delta, reason })
  }
  return out
}

/** 剥离正文里的 `<affinity ... />` 内部标记，防止泄露给聊天平台（保留代码块内字面量）。 */
export function stripAffinityTags(raw: string): string {
  const text = String(raw || '')
  if (!/<affinity\b/i.test(text)) return text
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  return text.replace(AFFINITY_TAG_RE, (tag, _attrs, offset) =>
    insideCode(ranges, offset, offset + tag.length) ? tag : '',
  )
}
