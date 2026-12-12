import { sharedRoomId, isSharedRoom, isPrivateRoom, roomKey } from '../../../src/core/bot/room.ts'
import { Session } from '../../../src/core/pipeline/session.ts'
import { groupResponseMode } from '../../../src/chat/policy/rules/access.ts'
import { toText } from '../../../src/core/message/element/element.ts'
import type { InboundMessage } from '../../../src/types/adapter/adapter.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'

export function createChatGateway({
  ctx,
  directory,
  logger,
  getConfig,
  engines,
  claimReply,
  personaMemoryRuntime,
}) {
  const log = logger.child('chat')

  function claimPrivateReply(bot: BotLike, message: InboundMessage) {
    if (message.type !== 'private') return false
    const text = message.content ?? toText(message.elements)
    return claimReply(
      roomKey({ platform: bot.platform, botId: bot.id, type: 'private', id: message.userId }),
      message.userId,
      text,
    )
  }

  let flushing = false
  async function flushOutbox() {
    if (flushing) return
    flushing = true
    try {
      for (const hub of engines().list()) await flushHub(hub)
    } finally {
      flushing = false
    }
  }
  async function flushHub(hub) {
    const bot: BotLike | undefined = hub.bot()
    if (bot?.status !== 'online') return
    try {
      const r = await hub.flushOutbox(
        (item) =>
          !item.incomingReply ||
          !isSharedRoom(item.chatId) ||
          groupResponseMode(getConfig(), sharedRoomId(item.chatId), { chatId: item.chatId }) ===
            'chat',
        async (item, result) => {
          if (item.proactive) {
            try {
              await hub.noteProactive(item.chatId, item.message || [], {
                proactiveCause: item.proactive,
              })
            } catch (error) {
              logger.child('outbox').warn('补发后补记主动发言失败：', error.message)
            }
          }
          if (
            !isPrivateRoom(item.chatId) ||
            item.deliveryScope?.selfId !== bot.selfId ||
            result?.queued
          )
            return
          const sent = Array.isArray(result) ? result[0] : (result?.message_id ?? result?.id)
          personaMemoryRuntime.confirmDelivery(item.chatId, sent, item.deliveryScope)
        },
      )
      if (r.sent || r.dropped || r.left)
        log.info(
          `${bot.platform}/${bot.id} 补发队列：成功 ${r.sent}，丢弃 ${r.dropped}，剩余 ${r.left}`,
        )
    } catch (error) {
      log.warn('补发队列出错：', error.message)
    }
  }
  ctx.effect(
    () =>
      ctx.interval(() => {
        flushOutbox().catch(() => {})
      }, 10_000),
    'aurabot: 补发队列',
  )

  function respond(session, registry) {
    const live =
      session instanceof Session &&
      registry.get(session.bot.id, session.bot.platform) === session.bot
    const hub = engines().hubFor(session.bot)
    if (!live || !hub) return
    if (session.sentLog?.length) {
      const chatId = roomKey(session.target)
      for (const item of session.sentLog.splice(0)) {
        try {
          hub.noteSaid?.(chatId, item.text)
        } catch (error) {
          log.warn('出站回写失败：', String((error as Error)?.message ?? error))
        }
      }
    }
    return { result: hub.onMessage(session, Boolean(session.quote?.deletedAt)) }
  }

  return {
    flushOutbox,
    respond,
    beforeMessage: (bot: BotLike, message: InboundMessage) => claimPrivateReply(bot, message),
    beforeEvent: (event: string, payload: unknown, bot: BotLike,
      enqueue: (work: () => Promise<unknown> | void) => void) => {
      if (event === 'chat-notice') {
        const notice = payload as {
          type: InboundMessage['type']
          channelId: string
          userId: string
          action: string
        }
        if (
          (notice.action === 'poke' || notice.action === 'file') &&
          !directory.authority(
            { platform: bot.platform, botId: bot.id },
            {
              userId: String(notice.userId),
              type: notice.type,
              channelId: String(notice.channelId),
            },
          )
        )
          return false
        // OneBot also publishes chat-notice for plugins. The standard deletion
        // event below owns the single model input and quote invalidation.
        if (notice.action === 'recall') return
        enqueue(() => engines().hubFor(bot)?.onNotice(notice))
      }
      if (event === 'message-deleted') {
        const row = payload as {
          type: InboundMessage['type']
          channelId: string
          messageId: string
          userId?: string
          operatorId?: string
          timestamp?: number
        }
        const actor = row.operatorId || row.userId || (row.type === 'private' ? row.channelId : '')
        engines().hubFor(bot)?.recallQuote(
          roomKey({ platform: bot.platform, botId: bot.id, type: row.type, id: row.channelId }),
          row.messageId,
        )
        if (actor) enqueue(() => {
          if (directory.authority(
            { platform: bot.platform, botId: bot.id }, { ...row, userId: String(actor) },
          ))
            return engines().hubFor(bot)?.onNotice({ ...row, action: 'recall', userId: row.userId || actor })
        })
      }
    },
  }
}
