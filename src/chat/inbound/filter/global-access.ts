export interface InboundRule {
  platform: string
  botId?: string
  id: string
  channels?: '*' | string[]
}

export interface InboundAccess {
  allBots?: Array<{ platform: string; botId: string }>
  platformLimits?: Array<{ platform: string; limitGroups: boolean; limitPrivate: boolean; blacklistEnabled?: boolean }>
  limitGroups: boolean
  limitPrivate: boolean
  groups: InboundRule[]
  privateUsers: InboundRule[]
  blacklistEnabled?: boolean
  blockedGroups?: InboundRule[]
  blockedUsers: InboundRule[]
}

export const defaultInboundAccess: InboundAccess = {
  allBots: [{ platform: 'sandbox', botId: 'sandbox-bot' }], limitGroups: true, limitPrivate: true, blacklistEnabled: false, blockedGroups: [], groups: [], privateUsers: [], blockedUsers: [],
}

type Actor = { platform: string; id: string }
type Incoming = { type: string; channelId: string; userId: string }

function identifier(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && value === value.trim() && value.length <= 256 && !/[\p{Cc}]/u.test(value)
}

export function validInboundAccess(value: unknown): value is InboundAccess {
  if (!value || typeof value !== 'object') return false
  const gate = value as InboundAccess
  return (gate.allBots === undefined || (Array.isArray(gate.allBots) && gate.allBots.every(row => row && identifier(row.platform) && row.platform !== '*' && identifier(row.botId)) &&
    new Set(gate.allBots.map(row => JSON.stringify([row.platform, row.botId]))).size === gate.allBots.length)) &&
    (gate.blacklistEnabled === undefined || typeof gate.blacklistEnabled === 'boolean') && typeof gate.limitGroups === 'boolean' && typeof gate.limitPrivate === 'boolean' &&
    (gate.platformLimits === undefined || (Array.isArray(gate.platformLimits) && gate.platformLimits.every(row => row && identifier(row.platform) && row.platform !== '*' &&
      (row.blacklistEnabled === undefined || typeof row.blacklistEnabled === 'boolean') && typeof row.limitGroups === 'boolean' && typeof row.limitPrivate === 'boolean') &&
      new Set(gate.platformLimits.map(r => r.platform)).size === gate.platformLimits.length)) &&
    [gate.groups, gate.privateUsers, gate.blockedUsers, gate.blockedGroups === undefined ? [] : gate.blockedGroups].every(list => Array.isArray(list) && list.every(rule =>
      rule && identifier(rule.platform) && identifier(rule.id) &&
      (rule.channels === undefined || (list === gate.blockedUsers && (rule.channels === '*' || (Array.isArray(rule.channels) && rule.channels.length && rule.channels.every(identifier))))) &&
      (rule.botId === undefined || (rule.platform !== '*' && identifier(rule.botId)))))
}

export function acceptsInbound(gate: InboundAccess | undefined, bot: Actor, message: Incoming): boolean {
  if (!gate) return true
  const membership = listMembership(gate, bot, message)
  if (membership === 'blacklisted') return false
  const local = gate.platformLimits?.find(r => r.platform === bot.platform)
  const limited = message.type === 'private' ? gate.limitPrivate || local?.limitPrivate : gate.limitGroups || local?.limitGroups
  return !limited || membership === 'whitelisted'
}

export function listMembership(gate: InboundAccess | undefined, bot: Actor, message: Incoming, includeWholeBot = true): 'blacklisted' | 'whitelisted' | 'ordinary' {
  if (!gate) return 'ordinary'
  const listed = (list: InboundRule[], id: string) => list.some(rule => rule.id === id &&
    (rule.platform === '*' || rule.platform === bot.platform) && (!rule.botId || rule.botId === bot.id) &&
    (rule.channels === undefined || (message.type !== 'private' && (rule.channels === '*' || rule.channels.includes(message.channelId)))))
  const local = gate.platformLimits?.find(r => r.platform === bot.platform)
  if ((gate.blacklistEnabled || local?.blacklistEnabled) &&
      (listed(gate.blockedUsers, message.userId) || (message.type !== 'private' && listed(gate.blockedGroups ?? [], message.channelId)))) return 'blacklisted'
  if (includeWholeBot && gate.allBots?.some(row => row.platform === bot.platform && row.botId === bot.id)) return 'whitelisted'
  const listedHere = message.type === 'private' ? listed(gate.privateUsers, message.userId) : listed(gate.groups, message.channelId)
  return listedHere ? 'whitelisted' : 'ordinary'
}

type Owner = { platform: string; botId?: string; userId: string }
export function allowNewOwnerChats(gate: InboundAccess, owners: Owner[], previous: Owner[] = []): InboundAccess {
  const key = (platform: string, botId: string | undefined, id: string) => JSON.stringify([platform, botId || '', id])
  const keys = new Set([...gate.privateUsers.map(row => key(row.platform, row.botId, row.id)), ...previous.map(row => key(row.platform, row.botId, row.userId))])
  const privateUsers = [...gate.privateUsers]
  for (const { platform, botId, userId } of owners) {
    const scope = key(platform, botId, userId)
    if (keys.has(scope)) continue
    privateUsers.push({ platform, ...(botId && { botId }), id: userId })
    keys.add(scope)
  }
  return { ...gate, privateUsers }
}
