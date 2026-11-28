const SM_REGION = {
  person: { label: '人物', color: '#378b9f' },
  event: { label: '经历', color: '#bf658b' },
  core: { label: '核心', color: '#9461ac' },
  // 深色底上原色太淡（#a9bcd8 / #5b6678 / #8b93a7 几乎融进背景），统一提亮
  knowledge: { label: '知识', color: '#6279b4' },
  outdated: { label: '已过时', color: '#78727d' },
  archived: { label: '已归档', color: '#817789' },
}

const SM_TIER_LABEL = { short: '临时', long: '长期', core: '永久' }

const SM_EDGE_KINDS = { person: '同一个人', tag: '同标签', similar: '内容相似', conflict: '冲突', assoc: '联想' }

const SM_EDGE_WHITE = '220, 230, 245'

const SM_CHILD_TINTS = ['255, 159, 200', '127, 212, 255', '255, 209, 102', '167, 139, 250', '134, 239, 172', '240, 166, 202', '186, 146, 255']

const SM_GROUP_TINTS = ['255, 209, 102', '134, 239, 172', '127, 212, 255', '255, 159, 200', '167, 139, 250', '255, 160, 122', '186, 146, 255', '248, 113, 113']

const smClamp = (n, min, max) => Math.min(max, Math.max(min, n))
/** 星图搜索/筛选：记忆星图渲染前统一判一次，避免筛选逻辑和渲染各写一套（#85）。 */

const smStarMatches = (s, query = '', typeFilter = '', quickFilter = '', nowMs = Date.now()) => {
  const q = String(query || '').trim().toLowerCase()
  if (q) {
    const hay = [s.text, s.about, s.aboutName, ...(Array.isArray(s.tags) ? s.tags : [])].join(' ').toLowerCase()
    if (!hay.includes(q)) return false
  }
  if (typeFilter) {
    if (typeFilter === 'archived') { if (!s.archivedAt) return false }
    else if (typeFilter === 'outdated') { if (!s.invalidAt || s.archivedAt) return false }
    else if (typeFilter === 'core') { if (s.tier !== 'core' && s.region !== 'core') return false }
    else if (s.region !== typeFilter) return false
  }
  if (quickFilter === 'dim' && !(Number(s.brightness) < 0.35)) return false
  if (quickFilter === 'recent') {
    const at = Number(s.lastHit || s.at || 0)
    if (!at || nowMs - at > 7 * 86400_000) return false
  }
  return true
}

const smTintIndexOf = (id) => {
  const text = String(id || '')
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  return hash % SM_GROUP_TINTS.length
}

// 按 id 哈希取色，撞色时顺延到下一个空位，保证这批模块颜色互不相同。
const smTintMapOf = (groups = []) => {
  const map = new Map()
  const used = new Set()
  groups.forEach((group) => {
    let index = smTintIndexOf(group.id)
    for (let step = 0; step < SM_GROUP_TINTS.length; step += 1) {
      const candidate = (index + step) % SM_GROUP_TINTS.length
      if (!used.has(candidate)) { index = candidate; break }
    }
    used.add(index)
    map.set(group.id, SM_GROUP_TINTS[index])
  })
  return map
}

const smShortText = (v, n = 12) => (String(v || '').length > n ? String(v || '').slice(0, n) + '…' : String(v || ''))

const SM_DUST = Array.from({ length: 140 }, (_, i) => {
  const a = Math.imul(i + 3, 1103515245) >>> 0
  const b = Math.imul(i + 11, 12345) >>> 0
  return { x: (a % 1000) / 1000, y: (b % 1000) / 1000, size: 0.6 + ((a >>> 8) % 100) / 100 * 1.2 }
})

// 会缓慢流动的远景星场：不同深度、不同速度，像一片在飘的星空。
const SM_FLOW = Array.from({ length: 160 }, (_, i) => {
  const a = Math.imul(i + 7, 2654435761) >>> 0
  const b = Math.imul(i + 19, 40503) >>> 0
  const c = Math.imul(i + 31, 1103515245) >>> 0
  const z = 0.35 + ((a >>> 8) % 100) / 100 * 0.65
  return { x: (a % 1000) / 1000, y: (b % 1000) / 1000, z, size: 0.5 + (((c >>> 8) % 100) / 100) * 1.1, speed: 0.006 + z * 0.022, warm: (c % 100) > 78 }
})

export { SM_REGION, SM_TIER_LABEL, SM_EDGE_KINDS, SM_EDGE_WHITE, SM_CHILD_TINTS, SM_GROUP_TINTS, smClamp, smStarMatches, smTintIndexOf, smTintMapOf, smShortText, SM_DUST, SM_FLOW }
