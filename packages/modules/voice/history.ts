import type { BotLike, Message } from '../../../src/types/adapter/bot.ts'
import type { Element } from '../../../src/types/core/element.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { ownersOn } from '../../../src/core/config/owners.ts'

interface HistoryRequest {
  platform?: string
  botId?: string
  userId?: string | number
}

interface SpeechRecognition {
  active(): boolean
  resolve(platform: string, botId: string, element: Element, messageId: string): unknown
  recognize(input: unknown, localOnly: boolean, current: () => boolean): Promise<{ text: string }>
}

export async function transcribeLastVoice(ctx: PluginContext, request: HistoryRequest = {}) {
  const { platform, botId, userId } = request
  if (Boolean(platform) !== Boolean(botId)) return { ok: false, message: '请选择平台和机器人账号' }
  if (userId != null && typeof userId !== 'string' && !Number.isSafeInteger(userId)) {
    return { ok: false, message: '请以文本传入完整的用户 ID' }
  }
  const user = String(userId ?? '').trim()
  const online = ctx.bots
    .list()
    .filter(
      (bot) =>
        bot.status === 'online' && (!platform || (bot.platform === platform && bot.id === botId)),
    )
  if (!online.length) return { ok: false, message: '机器人不在线' }

  const candidates: { bot: BotLike; id: string }[] = []
  for (const bot of online) {
    const owners = ownersOn(ctx.root.config, bot.platform, bot.id)
    if (user && !botId && !owners.includes(user)) continue
    const users = user ? [user] : owners
    for (const id of new Set(users)) candidates.push({ bot, id })
  }
  if (candidates.length !== 1) return { ok: false, message: '请指定平台、机器人账号和私聊用户 ID' }

  const { bot, id } = candidates[0]
  const self = bot.selfId
  const asr = ctx.get<SpeechRecognition>('asr')
  if (!asr?.active()) return { ok: false, message: '请先开启语音识别' }
  const current = () =>
    bot.status === 'online' &&
    bot.selfId === self &&
    ctx.bots.get(bot.id, bot.platform) === bot &&
    ctx.get('asr') === asr &&
    asr.active()
  const changed = { ok: false, message: '机器人账号或语音识别服务已改变，请重新选择' }
  const history = await bot.getMessageList(id, {
    address: 'user',
    channelType: 'private',
    limit: 30,
  })
  if (!current()) return changed
  let last: { message: Message; element: Element } | undefined
  for (const message of history) {
    if (message.userId !== id || (message.channelType && message.channelType !== 'private'))
      continue
    if (last && (message.createdAt ?? 0) < (last.message.createdAt ?? 0)) continue
    for (const element of message.elements ?? []) {
      if (element.type === 'voice') last = { message, element }
    }
  }
  if (!last) return { ok: false, message: '最近的聊天里没有对方发的语音' }
  const started = Date.now()
  const input = asr.resolve(bot.platform, bot.id, last.element, last.message.id)
  const { text } = await asr.recognize(input, true, current)
  if (!current()) return changed
  const at = last.message.createdAt
  return {
    ok: Boolean(text),
    heard: text,
    at: at == null ? '' : new Date(at).toLocaleString(),
    ms: Date.now() - started,
  }
}
