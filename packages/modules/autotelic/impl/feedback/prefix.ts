import { createHash } from 'node:crypto'

type BuildPrefixOptions = Partial<Record<'personaSummary' | 'instincts' | 'constraints', any>>
type KeyOfOptions = Partial<Record<'personaSummary' | 'instincts' | 'constraints', any>>

const SECTION_SEP = '\n\n'
const HEAD_RULES =
  '【强制约束规则】以下条款由主人制定，违反任何一条的行动与候选直接打回，不允许改写挽救。'

export function buildPrefix({
  personaSummary = '',
  instincts = [],
  constraints = '',
}: BuildPrefixOptions = {}) {
  const parts = []
  const persona = String(personaSummary || '').trim()
  if (persona) parts.push(persona)
  for (const it of Array.isArray(instincts) ? instincts : []) {
    const content = String(it?.content || '').trim()
    if (!content) continue
    parts.push(
      `【本能·${String(it?.title || it?.id || '未命名')}】（本段由本能层自动晋升写入）\n${content}`,
    )
  }
  const rules = String(constraints || '').trim()
  if (rules) parts.push(`${HEAD_RULES}\n${rules}`)
  return parts.join(SECTION_SEP)
}

export function hashPrefix(text) {
  return createHash('sha256')
    .update(String(text || ''), 'utf8')
    .digest('hex')
    .slice(0, 16)
}

export function createPrefixCache() {
  let cache = { key: null, text: '', version: '' }
  const keyOf = (p: KeyOfOptions = {}) =>
    JSON.stringify([
      p.personaSummary || '',
      (p.instincts || []).map((i) => `${i?.id}|${i?.title}|${i?.content}`),
      p.constraints || '',
    ])
  return {
    build(p) {
      const key = keyOf(p)
      if (cache.key === key) return cache.text
      const text = buildPrefix(p)
      cache = { key, text, version: hashPrefix(text) }
      return text
    },
    version(p) {
      return hashPrefix(buildPrefix(p))
    },
    changed(p) {
      const key = keyOf(p)
      return cache.key !== key
    },
  }
}
