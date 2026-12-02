import { MessageEncoder } from '../../../../src/core/message/element/encoder.ts'
import { h } from '../../../../src/core/message/element/element.ts'
import type { Element } from '../../../../src/types/core/element.ts'
import type { InboundMessage } from '../../../../src/types/adapter/adapter.ts'

export interface Person { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
export interface Chat extends Person { type: string; title?: string }
interface Entity { type: string; offset: number; length: number; user?: Person }
export interface WireMessage {
  message_id: number
  date: number
  chat: Chat
  from?: Person
  sender_chat?: Chat
  text?: string
  caption?: string
  entities?: Entity[]
  caption_entities?: Entity[]
  reply_to_message?: { message_id: number; from?: Person }
  photo?: unknown[]
  voice?: unknown
  video?: unknown
  document?: { file_name?: string }
  new_chat_members?: Person[]
  left_chat_member?: Person
}
export interface Update { update_id: number; message?: WireMessage; edited_message?: WireMessage }

export const displayName = (user: Person) => [user.first_name,user.last_name].filter(Boolean).join(' ') || user.username || String(user.id)

export function inbound(message: WireMessage, sn: number, self: Person): InboundMessage | undefined {
  if (!message.from || message.from.is_bot || message.sender_chat) return
  const input = message.text ?? message.caption ?? ''
  const entities = message.entities ?? message.caption_entities ?? []
  const elements: Element[] = []
  if (message.reply_to_message) {
    elements.push(h.quote(message.reply_to_message.message_id))
    if (message.reply_to_message.from?.id === self.id) elements.push(h.at(self.id, self.username))
  }
  let cursor = 0
  for (const entity of entities) {
    if (entity.offset < cursor || entity.offset + entity.length > input.length) continue
    const value = input.slice(entity.offset, entity.offset + entity.length)
    let result: Element[] | undefined
    if (entity.type === 'text_mention' && entity.user) result = [h.at(entity.user.id, displayName(entity.user))]
    if (entity.type === 'mention' && self.username && value.toLowerCase() === '@' + self.username.toLowerCase()) result = [h.at(self.id, self.username)]
    if (entity.type === 'bot_command' && entity.offset === 0 && value.includes('@')) {
      const [cmd, handle] = value.split('@')
      if (handle.toLowerCase() !== self.username?.toLowerCase()) return
      result = [h.at(self.id, self.username), h.text(cmd)]
    }
    if (!result) continue
    if (entity.offset > cursor) elements.push(h.text(input.slice(cursor, entity.offset)))
    elements.push(...result)
    cursor = entity.offset + entity.length
  }
  if (cursor < input.length) elements.push(h.text(input.slice(cursor)))
  const attachment = message.photo ? '[图片]' : message.voice ? '[语音]' : message.video ? '[视频]'
    : message.document ? '[文件] ' + (message.document.file_name || '') : ''
  if (attachment) elements.push(h.text(attachment))
  if (!elements.length) return
  const direct = message.chat.type === 'private'
  return {
    type: direct ? 'private' : 'group', channelId: String(message.chat.id),
    guildId: direct ? undefined : String(message.chat.id), userId: String(message.from.id),
    userName: displayName(message.from), messageId: String(message.message_id), sn,
    timestamp: message.date * 1000, elements, raw: message,
  }
}

interface TextPayload {
  text: string
  entities: { type: 'text_link'; offset: number; length: number; url: string }[]
  reply_parameters?: { message_id: number }
}

export class TelegramMessageEncoder<Result> extends MessageEncoder<Result> {
  private text = ''
  private entities: TextPayload['entities'] = []
  private replyTo: string | undefined
  private readonly submit: (payload: TextPayload) => Promise<Result>

  constructor(submit: (payload: TextPayload) => Promise<Result>, replyTo?: string) {
    super()
    this.submit = submit
    this.replyTo = replyTo
  }

  protected async visit({ type, attrs, children }: Element) {
    if (type === 'quote') this.replyTo ??= String(attrs.id)
    else if (type === 'text') this.text += String(attrs.content ?? '')
    else if (type === 'br') this.text += '\n'
    else if (type === 'at') {
      const label = '@' + (attrs.name || attrs.id)
      if (/^\d+$/.test(String(attrs.id))) this.entities.push({
        type: 'text_link', offset: this.text.length, length: label.length, url: 'tg://user?id=' + attrs.id,
      })
      this.text += label
    } else if (children) await this.render(children)
  }

  protected flush() {
    if ([...this.text].length > 4096) throw new Error('Telegram 文本消息超过 4096 个字符')
    return this.submit({ text: this.text, entities: this.entities,
      ...(this.replyTo ? { reply_parameters: { message_id: Number(this.replyTo) } } : {}) })
  }
}
