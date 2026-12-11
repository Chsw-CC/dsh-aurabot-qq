export const DEFAULT_GROUP_POLICY = {
  proactiveEnabled: true,
  attentionMode: 'context',
  engagedEnabled: null,
  interjectChance: 0.22,
  cooldownSec: 60,
  maxPerHour: 10,
  quietHours: [1, 8],

  guestQuietFrom: null,
  guestQuietTo: null,
  minRecentMessages: 2,
  activeWindowSec: 300,

  interests: [
    '白米饭',
    '米饭',
    '吃饭',
    '好吃',
    '饿了',
    '游戏',
    '追剧',
    '番剧',
    '动漫',
    '猫',
    '狗',
    '鲸鱼',
    '鱼',
    '睡觉',
    '熬夜',
    '困',
    '天气',
    '下雨',
    '表情包',
    '女仆',
    '可爱',
    '奶茶',
    '甜品',
  ],
  minRelevance: 0.18,
  engagedMax: 4,
  burstMax: 8,
  burstWindowSec: 120,
  ignoreAtOthers: false,
  mustMaxPerHour: 100,
}

export const GROUP_THREAD_TTL_MS = 120_000
export const GROUP_THREAD_RELAY_DEBOUNCE_MS = 3_500

export interface GroupThreadState {
  participants: Set<string>
  expiresAt: number
  lastBotText: string
  lastBotAt: number
  relayPending: boolean
}

export function touchGroupThread(
  threads: Map<string, GroupThreadState>,
  chatId: string,
  participantIds: Iterable<string>,
  botText: string,
  now = Date.now(),
  ttlMs = GROUP_THREAD_TTL_MS,
): GroupThreadState | null {
  const cleanIds = [...participantIds].map((id) => String(id || '').trim()).filter(Boolean)
  if (!cleanIds.length) return null
  const prev = threads.get(chatId)
  const participants = prev && now < prev.expiresAt ? new Set(prev.participants) : new Set<string>()
  for (const id of cleanIds) participants.add(id)
  const next: GroupThreadState = {
    participants,
    expiresAt: now + ttlMs,
    lastBotText: String(botText || '')
      .trim()
      .slice(0, 300),
    lastBotAt: now,
    relayPending: false,
  }
  threads.set(chatId, next)
  return next
}

export function relayGroupThread(
  threads: Map<string, GroupThreadState>,
  chatId: string,
  targetIds: Iterable<string>,
  selfId = '',
  now = Date.now(),
  ttlMs = GROUP_THREAD_TTL_MS,
): GroupThreadState | null {
  const current = threads.get(chatId)
  if (!current || now >= current.expiresAt) {
    threads.delete(chatId)
    return null
  }
  for (const raw of targetIds) {
    const id = String(raw || '').trim()
    if (!id || id === 'all' || (selfId && id === String(selfId))) continue
    current.participants.add(id)
  }
  current.expiresAt = now + ttlMs
  current.relayPending = true
  return current
}

export function parseRelayDecision(raw: unknown): 'yes' | 'no' | 'unknown' {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (!text) return 'unknown'
  if (/^(y|yes|true|是|相关|有关|继续)/.test(text)) return 'yes'
  if (/^(n|no|false|否|不相关|无关|不是)/.test(text)) return 'no'
  return 'unknown'
}

export function topicRelevance(recentTexts, interests, memoryScore = 0) {
  const txt = (recentTexts || []).join(' ')
  let hits = 0
  for (const w of interests || []) if (w && txt.includes(w)) hits++
  return Math.min(1, hits * 0.3 + Math.max(0, Math.min(1, memoryScore)) * 0.5)
}

export function policyFor(global, overrides, groupId) {
  const g = { ...DEFAULT_GROUP_POLICY, ...(global || {}) }
  const o = overrides && overrides[String(groupId)]
  return o ? { ...g, ...o } : g
}

function guestQuietActive(now, from, to) {
  const parse = (v) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim())
    if (!m) return null
    const h = Number(m[1])
    const mi = Number(m[2])
    return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 ? h * 60 + mi : null
  }
  const a = parse(from)
  const b = parse(to)
  if (a === null || b === null || a === b) return false
  const d = new Date(now)
  const cur = d.getHours() * 60 + d.getMinutes()
  return a < b ? cur >= a && cur < b : cur >= a || cur < b
}

export function inQuietHours(hour, quiet) {
  if (!Array.isArray(quiet) || quiet.length !== 2) return false
  const [a, b] = quiet.map(Number)
  if (a === b) return false
  return a < b ? hour >= a && hour < b : hour >= a || hour < b
}

export function decideGroupReply(p) {
  const pol = p.policy || DEFAULT_GROUP_POLICY
  const text = String(p.text || '')
  const rand = p.rand || Math.random
  const said = p.botReplyTimes || []
  const burst = said.filter((t) => p.now - t < (pol.burstWindowSec ?? 120) * 1000).length

  const atOther = !p.mentioned && p.atOthers === true
  const hit = atOther ? undefined : (pol.wakeWords ?? []).find((w) => w && text.includes(w))

  const shortAsk = Boolean(
    burst > 0 &&
      p.lastIsBot &&
      !atOther &&
      !p.atOthersAny &&
      String(text).trim().length <= 12 &&
      /[？?]|不说话了|人呢|跑了|去哪|怎么了|在吗|说话/.test(text),
  )

  const calling = Boolean(p.mentioned || p.repliedToBot || hit || shortAsk || p.continuation)

  if (!p.fromOwner && guestQuietActive(p.now, pol.guestQuietFrom, pol.guestQuietTo)) {
    return { reply: false, mode: 'none', reason: '对外静默窗口，只有主人叫得醒她' }
  }
  if (burst >= (pol.burstMax ?? 8) && !calling) {
    return { reply: false, mode: 'none', reason: `刚说了太多（${burst} 次），歇一会儿` }
  }

  const mustMax = Number(pol.mustMaxPerHour ?? 100)
  const mustHour = (p.mustTimes || []).filter((t) => p.now - t < 3600_000).length
  if (!p.fromOwner && mustMax > 0 && mustHour >= mustMax) {
    return { reply: false, mode: 'none', reason: `这小时被叫了 ${mustHour} 次，回够了，歇一歇` }
  }
  if (p.mentioned) return { reply: true, mode: 'must', reason: '被 @' }
  if (p.repliedToBot) return { reply: true, mode: 'must', reason: '引用了她的消息' }
  if (hit) return { reply: true, mode: 'must', reason: `叫到了「${hit}」` }
  if (p.threadReply === 'handoff')
    return { reply: false, mode: 'none', reason: '参与者把问题交给别人回答，继续观察' }
  if (p.addressedElsewhere && (pol.attentionMode || 'context') === 'context')
    return { reply: false, mode: 'none', reason: '群友正在彼此对话' }
  if (p.continuation) return { reply: true, mode: 'engaged', reason: '接着说同一轮的话' }
  if (shortAsk) return { reply: true, mode: 'must', reason: '刚说完被追问' }
  if (p.threadReply === 'direct') return { reply: true, mode: 'engaged', reason: '延续刚才的对话' }
  if (p.threadReply === 'relay')
    return { reply: true, mode: 'engaged', reason: '接力话题仍与刚才对话相关' }
  const rel = typeof p.relevance === 'number' ? p.relevance : 1

  const engagedEnabled =
    typeof pol.engagedEnabled === 'boolean' ? pol.engagedEnabled : pol.interjectChance > 0
  const proactiveEnabled = pol.proactiveEnabled !== false && pol.interjectChance > 0
  if (!engagedEnabled && !proactiveEnabled)
    return { reply: false, mode: 'none', reason: '插话关着' }
  if (inQuietHours(p.hour, pol.quietHours))
    return { reply: false, mode: 'none', reason: '静默时段' }
  const minRel = Number(pol.minRelevance) || 0

  if (
    engagedEnabled &&
    p.engagedUntil &&
    p.now < p.engagedUntil &&
    rel >= minRel &&
    (p.engagedRun || 0) < (pol.engagedMax ?? 2)
  ) {
    return {
      reply: true,
      mode: 'engaged',
      reason: `正聊得起劲，接着说（相关度 ${rel.toFixed(2)}）`,
    }
  }
  if (!proactiveEnabled) return { reply: false, mode: 'none', reason: '主动加入话题关着' }
  const times = p.interjectTimes || []
  const lastHour = times.filter((t) => p.now - t < 3600_000).length
  if (lastHour >= pol.maxPerHour) return { reply: false, mode: 'none', reason: '这小时插话够多了' }
  const last = times.length ? Math.max(...times) : 0
  if (p.now - last < pol.cooldownSec * 1000)
    return { reply: false, mode: 'none', reason: '插话冷却中' }
  if (p.opportunity) return { reply: true, mode: 'interject', reason: String(p.opportunity) }
  const recent = (p.recentTimes || []).filter((t) => p.now - t < pol.activeWindowSec * 1000).length
  if (recent < pol.minRecentMessages) return { reply: false, mode: 'none', reason: '群里没在聊' }

  if (minRel > 0 && rel < minRel)
    return { reply: false, mode: 'none', reason: `话题和她关系不大（相关度 ${rel.toFixed(2)}）` }
  const chance =
    minRel > 0 ? Math.min(0.8, pol.interjectChance * (1 + 4 * rel)) : pol.interjectChance
  if (rand() < chance)
    return {
      reply: true,
      mode: 'interject',
      reason: `话题相关，插一句（相关度 ${rel.toFixed(2)}）`,
    }
  return { reply: false, mode: 'none', reason: '这次不插话' }
}

export function pickAutoReply(fresh) {
  if (new Set(fresh.map((x) => x.uid)).size !== 1) return null
  const target = fresh.filter((x) => x.direct).at(-1)
  return target ? { mid: target.mid, uid: target.uid } : null
}

export function pickDirectRequester(fresh) {
  const direct = fresh.filter((x) => x.direct && x.uid && x.mid && String(x.mid) !== '0')
  if (new Set(direct.map((x) => String(x.uid))).size !== 1) return null
  const target = direct.at(-1)
  return { mid: String(target.mid), uid: String(target.uid) }
}

export function engagedHint(run = 0) {
  const said =
    run > 1
      ? `你已经连着接了 ${run - 1} 次，这期间没人叫你或回你，如果大家没接你的话可以自然停下。`
      : ''
  return `（群里这段没直接叫你，但话题和你沾边。${said}有想搭的话就自然接一句；实在接不上或话题重复无聊时再回 [沉默]）`
}

export function sameNameNote(lines) {
  const byName = new Map()
  for (const x of lines) {
    if (!x.nick || !x.uid) continue
    if (!byName.has(x.nick)) byName.set(x.nick, new Set())
    byName.get(x.nick).add(String(x.uid))
  }
  const dup = [...byName].filter(([, ids]) => ids.size > 1).map(([name]) => `「${name}」`)
  return dup.length
    ? `【注意：${dup.join('、')}这个名字不止一个人在用，他们是不同的人，按消息的 userId 区分，别把一个人的事安到另一个人头上。】
`
    : ''
}

type RoleQueryOptions = Partial<Record<'fresh', boolean>>
const ROLE_TTL = 10 * 60_000
export const ROLE_LABEL = { owner: '群主', admin: '管理员', member: '普通成员' }

export function createGroupRoles({ bot, getConfig, log }) {
  const cache = new Map()
  const inflight = new Map()

  async function fetchRole(gid) {
    const r = await bot().internal(
      'get_group_member_info',
      { group_id: Number(gid), user_id: Number(bot().selfId), no_cache: true },
      { timeoutMs: 8000 },
    )
    const role = ['owner', 'admin', 'member'].includes(r && r.role) ? r.role : 'member'
    cache.set(String(gid), { role, at: Date.now() })
    return role
  }

  async function get(gid, { fresh = false }: RoleQueryOptions = {}) {
    const c = cache.get(String(gid))
    if (!fresh && c && Date.now() - c.at < ROLE_TTL) return c.role
    if (!inflight.has(String(gid))) {
      inflight.set(
        String(gid),
        fetchRole(gid)
          .catch((error) => {
            log?.debug(`查群 ${gid} 里的身份失败：`, error.message)
            return c ? c.role : ''
          })
          .finally(() => inflight.delete(String(gid))),
      )
    }
    return inflight.get(String(gid))
  }

  function peek(gid) {
    const c = cache.get(String(gid))
    if (!c || Date.now() - c.at >= ROLE_TTL) get(gid).catch(() => {})
    return c ? c.role : ''
  }

  const canManage = (role) => role === 'owner' || role === 'admin'

  return { get, peek, canManage, label: (role) => ROLE_LABEL[role] || '不清楚' }
}
