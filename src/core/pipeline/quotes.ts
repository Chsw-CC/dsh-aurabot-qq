import type { InboundMessage } from '../../types/adapter/adapter.ts'
import type { SendEvent } from '../bot/send-events.ts'
import { targetForAccount } from '../bot/room.ts'
import { redact } from '../support/log/redact.ts'
import type { BotLike, Message } from '../../types/adapter/bot.ts'
import type { MessageQuote } from '../../types/core/session.ts'
import type { TargetType } from '../../types/core/target.ts'
import { h, toText } from '../message/element/element.ts'
import type { Database } from 'minato'
import { bindDatabaseStore } from '../store/database-binding.ts'
import { fetchedQuotes, withinQuoteBudget } from './quote-fetch.ts'
import { openQuoteIndex } from '../store/quote-index.ts'

export interface MessageDeletion {
  type: TargetType
  channelId: string
  messageId: string
}
function roomKey(bot: BotLike, channel: Pick<InboundMessage, 'type' | 'channelId'>) {
  return JSON.stringify([bot.platform, bot.id, bot.selfId, channel.type, channel.channelId])
}

const labels: Record<string, string> = {
  video: '[视频]', image: '[图片]', voice: '[语音]', audio: '[语音]', file: '[文件]',
  face: '[表情]', sticker: '[表情]', forward: '[合并转发]', quote: '[引用]', br: ' ',
}

function sentSummary(elements: SendEvent['elements']) {
  const text = elements.map(({ type, attrs }) => {
    if (type === 'text') return String(attrs.content ?? '')
    if (type === 'at') return '@' + String(attrs.name || attrs.id || '全体成员')
    if (type === 'video' && attrs.title) return '[视频 ' + String(attrs.title).slice(0, 100) + ']'
    return labels[type] || '[富媒体]'
  }).join('')
  return redact(text.replace(/(?:file:\/\/|base64:\/\/|data:\w+\/[^,]+,|[A-Za-z]:\\)\S+/gi, '[本地资源]'))
}

export function createQuoteHistory(
  file: () => string,
  database: () => Database | null | undefined,
) {
  let closed = false
  const recent = new Map<string, (Message & { room: string })[]>()
  function recentSent(bot: BotLike | undefined, chatId: string) {
    const target = targetForAccount(chatId, bot)
    if (!target || !bot || closed) return []
    const key = roomKey(bot, { type: target.type, channelId: target.id })
    return (recent.get(key) || []).filter((row) => Date.now() - row.createdAt! < 30 * 60_000)
  }
  const db = bindDatabaseStore(database, (service) => openQuoteIndex(service, file()))
  async function resolve(
    bot: BotLike,
    message: InboundMessage,
    room: string,
    id: string,
  ): Promise<MessageQuote> {
    const channelId = message.channelId
    const cached = await (await db())?.get(room, channelId, id)
    if (cached) return cached
    const ref = { id, channelId }
    fetchedQuotes.set(ref, null)
    try {
      const result = await withinQuoteBudget(() => bot.getMessage(channelId, id))
      if (
        closed ||
        roomKey(bot, message) !== room ||
        !result ||
        result.id !== id ||
        result.channelId !== channelId ||
        (result.channelType && result.channelType !== message.type)
      )
        return ref
      const updated = await (await db())?.get(room, channelId, id)
      if (updated) return updated
      const quote = {
        ...ref,
        userId: result.userId,
        content: (result.content ?? toText(result.elements || [])).slice(0, 8192),
        createdAt: result.createdAt,
      }
      fetchedQuotes.set(quote, result)
      return quote
    } catch {
      return ref
    }
  }
  return {
    recentSent,
    async sent({ bot, type, target, messageId: id, channelId, elements }: SendEvent) {
      const userId = bot.selfId
      if (closed || !userId || !id || id === '0' || !target.id) return
      const channel = channelId || target.id
      const room = roomKey(bot, { type, channelId: channel })
      const key = roomKey(bot, { type, channelId: target.id })
      const content = sentSummary(elements)
      const createdAt = Date.now()
      const visible = await (await db())?.record(
        room, id, userId, content, createdAt, elements.some((el) => el.type !== 'text'),
      )
      if (closed || visible === false || userId !== bot.selfId || !content.trim()) return
      const rows = (recent.get(key) || []).filter((row) => row.id !== id).slice(-5)
      rows.push({
        room,
        id,
        channelId: channel,
        channelType: type,
        userId,
        content: content.slice(0, 240),
        createdAt,
      })
      recent.delete(key)
      recent.set(key, rows)
      if (recent.size > 256) recent.delete(recent.keys().next().value)
    },
    async receive(bot: BotLike, message: InboundMessage) {
      if (closed) return
      const room = roomKey(bot, message)
      const [quote] = h.select(message.elements || [], 'quote')
      const id = String(quote?.attrs.id || '')
      if (message.messageId && !closed)
        await (
          await db()
        )?.record(
          room,
          message.messageId,
          message.userId,
          message.content ?? toText(message.elements || []),
          message.timestamp ?? Date.now(),
          message.elements?.some((el) => el.type !== 'text'),
        )
      if (id && id !== message.messageId) return resolve(bot, message, room, id)
    },
    async recall(bot: BotLike, message: MessageDeletion) {
      if (
        !closed &&
        message?.messageId &&
        message.channelId &&
        ['private', 'group', 'channel'].includes(message.type)
      ) {
        const room = roomKey(bot, message)
        for (const [key, rows] of recent) {
          const kept = rows.filter((row) => row.id !== message.messageId || row.room !== room)
          if (kept.length !== rows.length) recent.set(key, kept)
        }
        await (await db())?.recall(room, message.messageId, Date.now())
      }
    },
    close() {
      closed = true
      recent.clear()
    },
  }
}
