import { chatId as accountId } from '../../../../../src/core/bot/id.ts'
import { roomId, isPrivateRoom } from '../../../../../src/core/bot/room.ts'
// 记忆的纯函数层：切词、相似度、BM25 检索、遗忘曲线、时间与关联打分。
// 不碰存储、不碰模型；createMemoryStore 负责持久化，这里只做计算。

import { randomUUID } from 'node:crypto'
import { isPermanentTier } from './rules.ts'
import { type NormalizeRelationOptions, type CompressionClustersOptions, isCurrent, saidTime, looksLikeRuleMemory } from './query.ts'

/** 解析「回顾」的模型输出：{insights:[], style:[]}；老格式的纯数组当作 insights。 */
export function parseReflection(out) {
  const str = (t) => String(typeof t === 'string' ? t : t?.text || '').trim()
  const obj = String(out || '').match(/\{[\s\S]*\}/)
  if (obj) {
    try {
      const j = JSON.parse(obj[0])
      if (Array.isArray(j.insights) || Array.isArray(j.style)) {
        return { insights: (j.insights || []).map(str).filter(Boolean), style: (j.style || []).map(str).filter(Boolean) }
      }
    } catch (error) {}
  }
  const arr = String(out || '').match(/\[[\s\S]*\]/)
  try {
    return { insights: arr ? JSON.parse(arr[0]).map(str).filter(Boolean) : [], style: [] }
  } catch (error) {
    return { insights: [], style: [] }
  }
}

/** 解析提炼结果：容忍前后的废话、多余的逗号和被截断的结尾。解析不出来返回 null。 */
export function parseFacts(out) {
  const s = String(out || '')
  const start = s.includes('[{') ? s.indexOf('[{') : s.indexOf('[')
  if (start < 0) return null
  const body = s.slice(start)
  const clean = (x) => x.replace(/,\s*([\]}])/g, '$1')
  const whole = body.slice(0, body.lastIndexOf(']') + 1)
  const cut = clean(body.slice(0, body.lastIndexOf('}') + 1))
  for (const text of [whole, clean(whole), cut ? cut + ']' : '']) {
    try {
      const arr = JSON.parse(text)
      if (Array.isArray(arr)) return arr
    } catch (error) {}
  }
  return null
}

// 新格式和旧版纯数组都可读，旧模型不需要一次性迁移。
export function parseExtraction(out) {
  const text = String(out || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && (text.indexOf('[') < 0 || start < text.indexOf('['))) {
    if (end <= start) return null // 残缺对象里的 [] 不是旧格式的完整提炼结果
    try {
      const result = JSON.parse(text.slice(start, end + 1).replace(/,\s*([\]}])/g, '$1'))
      if (Array.isArray(result.facts)) return result
      if (Array.isArray(result.people) || Array.isArray(result.relations) || (result.chat && typeof result.chat === 'object' && !Array.isArray(result.chat))) return { ...result, facts: [] }
    } catch (error) {}
    return null
  }
  const facts = parseFacts(out)
  return facts ? { facts } : null
}

/**
 * 校验模型提炼的人物关系。身份由程序定：依据必须是这批真说过话的人，
 * 而且本人或主人说的才算，别人传的不记。不合格返回 null。
 */
export function normalizeRelation(x, { chatId = '', names = new Map(), owner = '', owners = new Set(owner ? [owner] : []) } : NormalizeRelationOptions = {}) {
  const word = (v) => (typeof v === 'string' ? v.trim() : '')
  let subj = word(x?.subj)
  let pred = word(x?.pred)
  let obj = word(x?.obj)
  if (!subj || !pred || !obj || subj === obj || [subj, pred, obj].some((v) => v.length > 20) || looksLikeRuleMemory(pred)) return null
  let subjQq = accountId(x.subj_qq)
  let objQq = accountId(x.obj_qq)
  const author = String(x.speaker || (isPrivateRoom(chatId) ? roomId(chatId) : ''))
  if (!names.has(author)) return null
  const who = names.get(author)
  // 说话人是关系的一方、却被写成宾语时，按真实主客方向翻回来。
  if (who && obj === who && subj !== who) { [subj, obj] = [obj, subj]; [subjQq, objQq] = [objQq, subjQq] }
  if (!owners.has(author) && subjQq !== author && objQq !== author && subj !== who && obj !== who) return null
  return { id: randomUUID().slice(0, 8), subj, subjQq, pred, obj, objQq, chatId, speaker: author, at: Date.now() }
}

export const relationText = (r) => `${r.subj} ${r.pred} ${r.obj}`
export const relationPair = (r) => [r.subjQq || r.subj, r.objQq || r.obj].sort().join('|')
export const relationHas = (r, qq, names = []) => String(r.subjQq || '') === String(qq) || String(r.objQq || '') === String(qq) || names.includes(r.subj) || names.includes(r.obj)

// ---------------- 记忆压缩：细节淡化 → 长期印象 ----------------
/** 压缩参数：每次整理最多调几次模型（成本上限）、每簇最少/最多几条、印象长度与敏感词。 */
export const COMPRESS = { maxCallsPerRun: 2, minItems: 4, maxItems: 8, minChars: 8, maxChars: 120 }
const COMPRESS_SENSITIVE = /密码|口令|验证码|token|api.?key|secret|身份证|银行卡/i

/**
 * 选可压缩的簇（纯函数，方便测试）：只压同「可见性来源 + about」的旧细节。
 * - 只收 source = auto / event / diary（手动、导入、面板、长期印象都不压）
 * - 年龄 >= afterDays、未过时、未压缩过、tier 不是 core
 * - 普通记忆按 chatId 分簇，群公共记忆按群分簇；不同 chatId 绝不混在一簇
 * @returns {Array<{key:string, chatId:string, scope:string, about:string, aboutName:string, ids:string[], items:object[]}>}
 */
export function compressionClusters (items, { now = Date.now(), afterDays = 14, minItems = COMPRESS.minItems } : CompressionClustersOptions = {}) {
  const days = Math.max(0, Number(afterDays) || 0)
  const cutoff = now - days * 86400_000
  const by = new Map()
  for (const m of Array.isArray(items) ? items : []) {
    if (!m || !isCurrent(m, now) || m.kind === 'seen' || m.compressedAt || m.followUp) continue
    if (isPermanentTier(m.tier) || m.source === 'abstract') continue
    if (!['auto', 'event', 'diary'].includes(String(m.source || ''))) continue
    const at = saidTime(m) || 0
    if (!at || at > cutoff) continue
    const group = m.scope === 'group'
    const chatId = String(m.chatId || '')
    const about = String(m.about || '')
    const key = JSON.stringify([group, chatId, about, group && m.selfId, group && m.personaId])
    if (!by.has(key)) by.set(key, { key, chatId, scope: group ? 'group' : '', about, aboutName: '', items: [] })
    const c = by.get(key)
    if (!c.aboutName && m.aboutName) c.aboutName = String(m.aboutName)
    c.items.push(m)
  }
  const out = []
  for (const c of by.values()) {
    if (c.items.length < Math.max(2, Number(minItems) || COMPRESS.minItems)) continue
    // 稳定排序：越新越靠后，取最近 minItems~maxItems 条交给模型（簇内 about 本来一致，防御性检查 mixed）
    c.items.sort((a, b) => (saidTime(a) || 0) - (saidTime(b) || 0))
    const items = c.items.slice(-COMPRESS.maxItems)
    const abouts = new Set(items.map((m) => String(m.about || '')))
    const about = abouts.size === 1 ? [...abouts][0] : ''
    out.push({ key: c.key, chatId: c.chatId, scope: c.scope, about, aboutName: about ? c.aboutName : '', ids: items.map((m) => String(m.id)), items })
  }
  // 确定性排序，便于测试与「每次整理最多 N 次调用」的稳定选择
  out.sort((a, b) => a.key.localeCompare(b.key))
  return out
}

/** 解析模型输出 {"text":"长期印象"}；坏 JSON / 缺 text 返回空串。 */
export function parseAbstract (out) {
  const hit = String(out || '').match(/\{[\s\S]*\}/)
  if (!hit) return ''
  try {
    const j = JSON.parse(hit[0])
    const t = typeof j === 'string' ? j : (j && (j.text ?? j.abstract ?? j.impression))
    return String(t || '').replace(/\s+/g, ' ').trim()
  } catch (error) {
    return ''
  }
}

/**
 * 校验模型写的长期印象（模型输出不可信）：长度 8~120、不含敏感词、不包含源记忆里没有的数字。
 * @returns {{ok:boolean, text?:string, message?:string}}
 */
export function checkAbstractText (text, sourceTexts = []) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const chars = [...t.replace(/\s/g, '')]
  if (chars.length < COMPRESS.minChars) return { ok: false, message: `太短（${chars.length} 字）` }
  if (chars.length > COMPRESS.maxChars) return { ok: false, message: `太长（${chars.length} 字）` }
  if (COMPRESS_SENSITIVE.test(t)) return { ok: false, message: '含敏感词' }
  const source = (Array.isArray(sourceTexts) ? sourceTexts : [sourceTexts]).join(' ')
  const known = new Set([...source.matchAll(/\d{2,}/g)].map((m) => m[0]))
  for (const n of [...t.matchAll(/\d{2,}/g)].map((m) => m[0])) {
    if (!known.has(n)) return { ok: false, message: `出现源记忆里没有的数字 ${n}` }
  }
  return { ok: true, text: t }
}

/**
 * directory：这个人格的记忆放在哪（记忆库、向量索引、召回日志），默认数据目录根下（见 personas.js 的 personaDataDir）。
 * blocked(qq)：别的人格里设了「不再记住」的人，这里也不记。
 */
