export interface InboundRule {
  platform: string
  botId?: string
  id: string
}

export interface InboundAccess {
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
  limitGroups: false, limitPrivate: false, blacklistEnabled: false, blockedGroups: [], groups: [], privateUsers: [], blockedUsers: [],
}

type Actor = { platform: string; id: string }
type Incoming = { type: string; channelId: string; userId: string }

function identifier(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && value === value.trim() && value.length <= 256 && !/[\p{Cc}]/u.test(value)
}

export function validInboundAccess(value: unknown): value is InboundAccess {
  if (!value || typeof value !== 'object') return false
  const gate = value as InboundAccess
  return (gate.blacklistEnabled === undefined || typeof gate.blacklistEnabled === 'boolean') && typeof gate.limitGroups === 'boolean' && typeof gate.limitPrivate === 'boolean' &&
    (gate.platformLimits === undefined || (Array.isArray(gate.platformLimits) && gate.platformLimits.every(row => row && identifier(row.platform) && row.platform !== '*' &&
      (row.blacklistEnabled === undefined || typeof row.blacklistEnabled === 'boolean') && typeof row.limitGroups === 'boolean' && typeof row.limitPrivate === 'boolean') &&
      new Set(gate.platformLimits.map(r => r.platform)).size === gate.platformLimits.length)) &&
    [gate.groups, gate.privateUsers, gate.blockedUsers, gate.blockedGroups === undefined ? [] : gate.blockedGroups].every(list => Array.isArray(list) && list.every(rule =>
      rule && identifier(rule.platform) && identifier(rule.id) && (rule.botId === undefined || (rule.platform !== '*' && identifier(rule.botId)))))
}

export function acceptsInbound(gate: InboundAccess | undefined, bot: Actor, message: Incoming): boolean {
  if (!gate) return true
  const membership = listMembership(gate, bot, message)
  if (membership === 'blacklisted') return false
  const local = gate.platformLimits?.find(r => r.platform === bot.platform)
  const limited = message.type === 'private' ? gate.limitPrivate || local?.limitPrivate : gate.limitGroups || local?.limitGroups
  return !limited || membership === 'whitelisted'
}

export function listMembership(gate: InboundAccess | undefined, bot: Actor, message: Incoming): 'blacklisted' | 'whitelisted' | 'ordinary' {
  if (!gate) return 'ordinary'
  const listed = (list: InboundRule[], id: string) => list.some(rule => rule.id === id &&
    (rule.platform === '*' || rule.platform === bot.platform) && (!rule.botId || rule.botId === bot.id))
  const local = gate.platformLimits?.find(r => r.platform === bot.platform)
  if ((gate.blacklistEnabled || local?.blacklistEnabled) &&
      (listed(gate.blockedUsers, message.userId) || (message.type !== 'private' && listed(gate.blockedGroups ?? [], message.channelId)))) return 'blacklisted'
  const listedHere = message.type === 'private' ? listed(gate.privateUsers, message.userId) : listed(gate.groups, message.channelId)
  return listedHere ? 'whitelisted' : 'ordinary'
}
