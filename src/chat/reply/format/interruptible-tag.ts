import { codeRanges, insideCode } from './tool-ranges.ts'

const INTERRUPTIBLE_TAG_RE =
  /<interruptible\b([^<>]*?)(?:\/>|>(?:\s*(true|false|0|1|yes|no)\s*)?<\/interruptible>)/gi
const ATTR_RE = /([a-zA-Z_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

function parseBoolean(raw: string): boolean | null {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true
  return null
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of raw.matchAll(ATTR_RE)) {
    const key = String(match[1] || '').toLowerCase()
    const val = match[2] ?? match[3] ?? match[4] ?? ''
    if (key) attrs[key] = val.trim()
  }
  return attrs
}

export function parseInterruptibleTag(raw: string): boolean | null {
  const text = String(raw || '')
  if (!/<interruptible\b/i.test(text)) return null
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  let decision: boolean | null = null
  for (const match of text.matchAll(INTERRUPTIBLE_TAG_RE)) {
    const start = match.index ?? 0
    if (insideCode(ranges, start, start + match[0].length)) continue
    const attrText = String(match[1] || '')
    const innerText = String(match[2] || '')
    const attrs = parseAttrs(attrText)
    const explicit = attrs.value ?? attrs.interruptible ?? attrs.allow ?? attrs.enabled ?? innerText
    let parsed = parseBoolean(explicit)
    if (parsed === null) {
      const bare = attrText.trim().toLowerCase()
      if (bare === 'false' || bare === 'true') parsed = bare === 'true'
    }
    if (parsed !== null) decision = parsed
  }
  return decision
}

export function stripInterruptibleTags(raw: string): string {
  const text = String(raw || '')
  if (!/<interruptible\b/i.test(text)) return text
  const ranges = text.includes('`') || text.includes('~~~') ? codeRanges(text) : []
  return text.replace(INTERRUPTIBLE_TAG_RE, (tag, _attrs, _inner, offset) =>
    insideCode(ranges, offset, offset + tag.length) ? tag : '',
  )
}
