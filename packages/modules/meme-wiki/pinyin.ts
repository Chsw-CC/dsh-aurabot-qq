/**
 * 纯 JS 轻量拼音首字母与模糊匹配工具（零原生编译依赖）。
 * 利用 V8 / ICU 内置 zh-CN 拼音排序规则将汉字映射到拼音首字母，
 * 并结合字符二元组 Dice 相似度与编辑距离容忍错别字、同音词与缩写。
 */

const zhCollator = new Intl.Collator('zh-CN', { sensitivity: 'base' })

const INITIAL_BOUNDS: ReadonlyArray<readonly [string, string]> = [
  ['a', '阿'], ['b', '八'], ['c', '擦'], ['d', '搭'], ['e', '蛾'],
  ['f', '发'], ['g', '噶'], ['h', '哈'], ['j', '击'], ['k', '喀'],
  ['l', '拉'], ['m', '妈'], ['n', '拿'], ['o', '哦'], ['p', '啪'],
  ['q', '期'], ['r', '然'], ['s', '撒'], ['t', '塌'], ['w', '挖'],
  ['x', '昔'], ['y', '压'], ['z', '匝'],
]

const initialCache = new Map<string, string>()

export function normalizeTerm(text: string): string {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim()
}

export function compactTerm(text: string): string {
  return normalizeTerm(text).replace(/\s+/g, '')
}

function charInitial(ch: string): string {
  if (/^[a-z0-9]$/i.test(ch)) return ch.toLowerCase()
  if (!/^[\u4e00-\u9fff]$/.test(ch)) return ''
  const cached = initialCache.get(ch)
  if (cached !== undefined) return cached
  let out = ''
  if (zhCollator.compare(ch, INITIAL_BOUNDS[0][1]) >= 0) {
    let lo = 0
    let hi = INITIAL_BOUNDS.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (zhCollator.compare(ch, INITIAL_BOUNDS[mid][1]) >= 0) lo = mid + 1
      else hi = mid - 1
    }
    out = INITIAL_BOUNDS[Math.max(0, hi)][0]
  }
  if (initialCache.size < 8192) initialCache.set(ch, out)
  return out
}

/** 提取中英文混合词条的拼音首字母串（例：「电子榨菜」→「dzzc」，「CCB笑传」→「ccbxc」）。 */
export function toPinyinInitials(text: string): string {
  const normalized = compactTerm(text)
  if (!normalized) return ''
  let out = ''
  for (const ch of normalized) out += charInitial(ch)
  return out
}

function bigrams(text: string): Set<string> {
  const set = new Set<string>()
  if (text.length < 2) {
    if (text) set.add(text)
    return set
  }
  for (let idx = 0; idx < text.length - 1; idx++) set.add(text.slice(idx, idx + 2))
  return set
}

/** 二元组 Dice 相似度（0..1）。 */
export function diceSimilarity(left: string, right: string): number {
  if (!left || !right) return 0
  if (left === right) return 1
  const a = bigrams(left)
  const b = bigrams(right)
  let overlap = 0
  for (const gram of a) if (b.has(gram)) overlap++
  return (2 * overlap) / (a.size + b.size)
}

/** 轻量受限编辑距离（短词错别字匹配）。 */
export function editDistance(left: string, right: string, limit = 3): number {
  if (left === right) return 0
  if (Math.abs(left.length - right.length) > limit) return limit + 1
  const rows = left.length + 1
  const cols = right.length + 1
  let prev = new Array<number>(cols)
  let curr = new Array<number>(cols)
  for (let col = 0; col < cols; col++) prev[col] = col
  for (let row = 1; row < rows; row++) {
    curr[0] = row
    let rowMin = row
    for (let col = 1; col < cols; col++) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1
      const val = Math.min(prev[col] + 1, curr[col - 1] + 1, prev[col - 1] + cost)
      curr[col] = val
      if (val < rowMin) rowMin = val
    }
    if (rowMin > limit) return limit + 1
    const tmp = prev
    prev = curr
    curr = tmp
  }
  return prev[cols - 1]
}

export interface IndexedKey {
  raw: string
  compact: string
  initials: string
}

export function indexKey(term: string): IndexedKey {
  const raw = normalizeTerm(term)
  const compact = raw.replace(/\s+/g, '')
  return { raw, compact, initials: toPinyinInitials(compact) }
}

/**
 * 计算查询词与单个索引键的综合相关性得分（0 表示不命中）。
 * 支持：精确匹配 > 包含匹配 > 拼音首字母匹配（含同音错字/缩写）> 模糊编辑距离/二元组匹配。
 */
export function scoreKeyMatch(query: IndexedKey, key: IndexedKey): number {
  if (!query.compact || !key.compact) return 0
  if (key.compact === query.compact) return 10000
  if (key.compact.length >= 2 && query.compact.includes(key.compact)) {
    return 3000 + Math.min(key.compact.length * 40, 800)
  }
  if (query.compact.length >= 2 && key.compact.includes(query.compact)) {
    return 2400 + Math.round((query.compact.length / key.compact.length) * 500)
  }
  if (query.initials.length >= 2 && key.initials.length >= 2) {
    if (key.initials === query.initials) {
      const lenBonus = 1 - Math.min(Math.abs(query.compact.length - key.compact.length) / Math.max(key.compact.length, 1), 1)
      return Math.round(1800 + lenBonus * 400)
    }
    if (query.initials.length >= 3 && key.initials.includes(query.initials)) {
      return Math.round(1100 + (query.initials.length / key.initials.length) * 350)
    }
    if (key.initials.length >= 3 && query.initials.includes(key.initials)) {
      return 950 + Math.min(key.initials.length * 20, 250)
    }
  }
  if (query.compact.length >= 2 && key.compact.length >= 2) {
    const maxDist = Math.min(2, Math.floor(Math.max(query.compact.length, key.compact.length) / 2))
    if (maxDist >= 1) {
      const dist = editDistance(query.compact, key.compact, maxDist)
      if (dist <= maxDist) return 1400 - dist * 320
    }
    const dice = diceSimilarity(query.compact, key.compact)
    if (dice >= 0.45) return Math.round(600 + dice * 700)
    if (query.initials.length >= 3 && key.initials.length >= 3) {
      const pyDist = editDistance(query.initials, key.initials, 1)
      if (pyDist <= 1) return 820 - pyDist * 180
    }
  }
  return 0
}
