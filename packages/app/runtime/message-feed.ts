import { randomUUID } from 'node:crypto'
import { messageFeedLimit, type FeedMessage } from '../../../src/types/core/feed-message.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { InboundMessage } from '../../../src/types/adapter/adapter.ts'
import type { Element } from '../../../src/types/core/element.ts'
import type { SendEvent } from '../../../src/core/bot/send-events.ts'
import { isSandboxBot } from '../../../src/core/config/owners.ts'
import { isHostOwner } from '../../../src/core/runtime/host-owner.ts'
import { redact } from '../../../src/core/support/log/redact.ts'
import type { createHttp } from '../http.ts'

const labels = new Map(Object.entries({
  image: '图片', img: '图片', audio: '语音', voice: '语音', video: '视频',
  file: '文件', face: '表情', sticker: '表情包', quote: '引用', forward: '合并转发',
}))

function clean(value: string, size = 120) {
  const text = redact(String(value || '').slice(0, size + 256))
    .replace(/AB-[a-f0-9]{20}/gi, '***')
    .replace(/(?:data:[^,\s]*;base64,|base64:\/\/)\S*/gi, '[附件]')
  return text.length > size ? text.slice(0, size) + '…' : text
}

// 只提取可见文字，不持有原始事件、附件地址、引用正文或机器人对象。
function preview(elements?: Element[], fallback = '') {
  if (!elements?.length) return clean(fallback, 1024)
  let text = ''
  let budget = 96
  function visit(nodes: Element[], depth: number) {
    for (const node of nodes) {
      if (--budget < 0 || text.length > 1280) return
      const label = labels.get(node.type)
      if (label) text += (text && !/[\s\]]$/.test(text) ? ' ' : '') + '[' + label + ']'
      else if (node.type === 'text') text += String(node.attrs.content ?? '').slice(0, 1280)
      else if (node.type === 'at') text += '@' + clean(node.attrs.name || node.attrs.id || '全体成员') + ' '
      else if (node.type === 'br') text += '\n'
      else if (node.children?.length && depth < 6) visit(node.children, depth + 1)
      else text += '[消息]'
    }
  }
  visit(elements, 0)
  return clean(text, 1024) + (budget < 0 ? '…' : '')
}

type Account = Pick<BotLike, 'platform' | 'id' | 'selfId'>

export function createMessageFeed() {
  let epoch = randomUUID()
  let seq = 0
  const rows: FeedMessage[] = []
  const seen = new Set<string>()
  const keys: string[] = []

  function record(bot: Account, msg: InboundMessage, outgoing: boolean) {
    try {
      if (isSandboxBot(bot)) return
      const room = msg.type === 'private' ? msg.userId : msg.channelId
      if (!room) return
      const key = msg.messageId && JSON.stringify(
        [bot.platform, bot.id, bot.selfId, msg.type, room, msg.messageId].map((v) => String(v).slice(0, 256)),
      )
      if (key && seen.has(key)) return
      const text = preview(msg.elements, msg.content)
      if (!text.trim()) return
      const row: FeedMessage = {
        seq: seq + 1, time: Date.now(), outgoing, text,
        platform: clean(bot.platform), botId: clean(bot.id), selfId: clean(bot.selfId),
        type: msg.type, room: clean(room),
        name: clean(msg.type === 'private' ? msg.userName : msg.channelName || msg.guildName),
        sender: outgoing ? '我' : clean(msg.memberName || msg.userName || msg.userId),
        userId: clean(outgoing ? bot.selfId : msg.userId),
      }
      rows.push(row)
      seq = row.seq
      keys.push(key)
      if (key) seen.add(key)
      if (rows.length > messageFeedLimit) {
        rows.shift()
        const expired = keys.shift()
        if (expired) seen.delete(expired)
      }
    } catch {
      // 无法预览的消息不能影响正常收发。
    }
  }

  return {
    receive(bot: Account, msg: InboundMessage) {
      if (msg.userId !== bot.selfId) record(bot, msg, false)
    },
    sent(event: SendEvent) {
      record(event.bot, {
        type: event.type, userId: event.userId || event.target.id,
        channelId: event.channelId || event.target.id, elements: event.elements,
        messageId: event.messageId,
      }, true)
    },
    clear() {
      rows.length = 0
      keys.length = 0
      seen.clear()
      epoch = randomUUID()
      seq = 0
    },
    read(previous: string, after: number) {
      const reset = previous !== epoch || !Number.isSafeInteger(after) || after < seq - rows.length || after > seq
      return { ok: true, epoch, seq, reset, rows: rows.slice(reset ? 0 : rows.length - (seq - after)) }
    },
  }
}

export function registerMessageFeed(http: ReturnType<typeof createHttp>, ctx, feed: ReturnType<typeof createMessageFeed>) {
  http.route('/panel/messages', (req, res) => {
    if (!isHostOwner(ctx, req)) {
      res.statusCode = 403
      return { ok: false, message: '仅 DSH 所有者可查看消息' }
    }
    const { epoch, after } = http.query(req)
    return feed.read(epoch, Number(after))
  })
}
