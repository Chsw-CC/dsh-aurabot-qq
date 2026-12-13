import type {
  Ctx,
  ToolContext,
  Target,
  SubscriptionSelection,
} from '../../../packages/sdk/aurabot.js'

export const subscriptionTargetFields = {
  messageId: { type: 'string', description: '本轮明确提出要求的原消息 ID' },
  destination: {
    type: 'string',
    enum: ['current', 'group', 'private'],
    description:
      '默认 current 本会话。用户指明群号用 group，要求发给自己私聊用 private。禁止跨平台、跨机器人或指定他人私聊。',
  },
  groupId: {
    type: 'string',
    description: '仅 group 时填原消息中的目标群号，不得用订阅来源 ID 代替。',
  },
}

export async function resolveSubscriptionTarget(
  ctx: Ctx,
  turn: ToolContext,
  args: Record<string, unknown>,
): Promise<SubscriptionSelection | { ok: false; message: string }> {
  const fail = (message: string) => ({ ok: false as const, message })
  const source = turn.target
  const selfId = turn.selfId
  const messageId = String(args.messageId ?? '')
  const read = () => turn.sourceMessage?.(messageId)
  const request = read()
  if (!source || !selfId || !turn.session?.platformTurn || !messageId || !request?.userId)
    return fail('请使用本轮真实用户消息 ID。')
  if (
    ['platform', 'bot', 'botId', 'selfId', 'userId', 'target', 'channelId', 'privateId'].some(
      (key) => args[key] != null,
    )
  )
    return fail('只能使用当前机器人，私聊只能发给请求者本人。')
  const bot = ctx.bots.get(source.botId, source.platform)
  if (!bot) return fail('当前机器人已离线。')
  const matches = (account: { id: string; platform: string; selfId: string }) =>
    account?.id === source.botId &&
    account.platform === source.platform &&
    account.selfId === selfId
  const authorized = () => {
    const msg = read()
    const session = turn.session
    return !!(
      ctx.root.config.enabled &&
      !ctx.root.config.debug &&
      session?.platformTurn &&
      session.bot &&
      matches(session.bot) &&
      matches(bot) &&
      bot.status === 'online' &&
      ctx.bots.get(source.botId, source.platform) === bot &&
      msg &&
      msg.userId === request.userId &&
      msg.text === request.text &&
      Math.min(session.authority, msg.authority) >= 4
    )
  }
  if (!authorized()) return fail('权限等级不够或会话已变更，管理订阅需要权限 4 或以上。')
  const groupId = String(args.groupId ?? '').trim()
  const mode = args.destination ?? (groupId ? 'group' : 'current')
  if (
    typeof mode !== 'string' ||
    !['group', 'current', 'private'].includes(mode) ||
    (mode === 'group') !== !!groupId
  )
    return fail('请明确选择本会话、指定群号或本人的私聊。')
  const personal = mode === 'private' || (mode === 'current' && source.type === 'private')
  if (
    personal &&
    source.type !== 'private' &&
    !/私聊|私信|私发|单独发|发我个人|直聊|\bdm\b/i.test(request.text)
  )
    return fail('请明确要求推送到自己的私聊。')
  const target: Target = {
    platform: bot.platform,
    botId: bot.id,
    type: personal ? 'private' : groupId ? 'group' : source.type,
    id: personal ? request.userId : groupId || source.id,
  }
  const other = target.type === 'group' && (source.type !== 'group' || target.id !== source.id)
  if (other) {
    const text = request.text.replace(
      /(?:https?:\/\/|(?:www\.)?steamcommunity\.com\/|space\.bilibili\.com\/)[^\s，。！？；、]+/gi,
      ' ',
    )
    if (!/^[-\w]{1,128}$/.test(groupId) || !text.split(/[^\w-]+/).includes(groupId))
      return fail('请在本轮请求中明确写出目标群 ID。')
  }
  const valid = () =>
    authorized() &&
    ctx.accessOf({
      bot,
      type: target.type,
      channelId: target.id,
      userId: personal ? request.userId : '',
      authority: 1,
    }) === 'whitelisted'
  if (!valid()) return fail('目标不在当前机器人的白名单内或已被禁用。')
  if (other) {
    if (!bot.getChannel || bot.supportsApi?.('getChannel') === false)
      return fail('当前机器人无法核对其他群，请在目标群里直接操作。')
    try {
      const channel = await bot.getChannel(groupId, 'group')
      if (!channel || channel.type === 'direct' || String(channel.id) !== groupId)
        return fail('当前机器人找不到这个群。')
    } catch {
      return fail('当前机器人无法确认目标群，请核对群号和加群状态。')
    }
  }
  if (!valid()) return fail('权限、白名单或机器人已变更。')
  const label = personal ? '你的私聊' : (target.type === 'channel' ? '频道 ' : '群 ') + target.id
  return { ok: true as const, target, selfId, request, valid, label }
}
