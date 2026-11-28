export interface InboundRule {
  platform: string
  botId?: string
  id: string
}

export interface InboundAccess {
  limitGroups: boolean
  limitPrivate: boolean
  groups: InboundRule[]
  privateUsers: InboundRule[]
  blockedUsers: InboundRule[]
}

export const defaultInboundAccess: InboundAccess = {
  limitGroups: false, limitPrivate: false, groups: [], privateUsers: [], blockedUsers: [],
}

type Actor = { platform: string; id: string }
type Incoming = { type: string; channelId: string; userId: string }

function identifier(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && value === value.trim() && value.length <= 256 && !/[\p{Cc}]/u.test(value)
}

export function validInboundAccess(value: unknown): value is InboundAccess {
  if (!value || typeof value !== 'object') return false
  const gate = value as InboundAccess
  return typeof gate.limitGroups === 'boolean' && typeof gate.limitPrivate === 'boolean' &&
    [gate.groups, gate.privateUsers, gate.blockedUsers].every(list => Array.isArray(list) && list.every(rule =>
      rule && identifier(rule.platform) && identifier(rule.id) && (rule.botId === undefined || (rule.platform !== '*' && identifier(rule.botId)))))
}

export function acceptsInbound(gate: InboundAccess | undefined, bot: Actor, message: Incoming): boolean {
  if (!gate) return true
  const listed = (list: InboundRule[], id: string) => list.some(rule => rule.id === id &&
    (rule.platform === '*' || rule.platform === bot.platform) && (!rule.botId || rule.botId === bot.id))
  if (listed(gate.blockedUsers, message.userId)) return false
  return message.type === 'private'
    ? !gate.limitPrivate || listed(gate.privateUsers, message.userId)
    : !gate.limitGroups || listed(gate.groups, message.channelId)
}
