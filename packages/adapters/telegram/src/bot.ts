import { Bot } from '../../../../src/core/bot/index.ts'
import { h } from '../../../../src/core/message/element/element.ts'
import type { BotStatus, Capability, Message, SendOptions } from '../../../../src/types/adapter/bot.ts'
import type { Api } from './api.ts'
import { displayName, TelegramMessageEncoder, type Chat, type Person, type WireMessage } from './message.ts'

export class TelegramBot extends Bot {
  readonly platform = 'telegram'
  readonly selfId: string
  status: BotStatus = 'online'
  readonly id: string
  readonly self: Person
  private readonly api: Api
  constructor(id: string, self: Person, api: Api) {
    super()
    this.id = id
    this.self = self
    this.api = api
    this.selfId = String(self.id)
  }
  supports(capability: Capability) { return ['text', 'at', 'quote', 'reaction'].includes(capability) }
  get user() { return { id: this.selfId, isBot: true, name: displayName(this.self), nick: this.self.username } }
  async getSelf() { return this.user }
  async getUser(id: string) {
    const chat = await this.api<Chat>('getChat', { chat_id: id })
    if (chat.type !== 'private') throw new Error('此 ID 对应群聊或频道')
    return { id: String(chat.id), name: displayName(chat), nick: chat.username }
  }
  async getChannel(id: string) {
    const chat = await this.api<Chat>('getChat', { chat_id: id })
    const direct = chat.type === 'private'
    return { id: String(chat.id), name: direct ? displayName(chat) : chat.title,
      type: direct ? 'direct' as const : 'text' as const, guildId: direct ? undefined : String(chat.id) }
  }
  async getGuild(id: string) {
    const channel = await this.getChannel(id)
    if (!channel.guildId) throw new Error('此 ID 对应私聊')
    return { id: channel.guildId, name: channel.name }
  }
  protected createMessageEncoder(channelId: string, options?: SendOptions) {
    return new TelegramMessageEncoder(async payload => {
      if (!payload.text.trim()) return { ok: false, skipped: true }
      const result = await this.api<WireMessage>('sendMessage', { chat_id: channelId, ...payload }, options?.timeoutMs)
      return { id: String(result.message_id), channelId: String(result.chat.id) }
    }, options?.replyTo)
  }
  sendPrivateMessage(userId: string, content: unknown, options?: SendOptions) {
    return this.sendMessage(userId, content, options)
  }
  async deleteMessage(channelId: string, messageId: string) {
    await this.api('deleteMessage', { chat_id: channelId, message_id: Number(messageId) })
  }
  async updateMessage(channelId: string, messageId: string, content: unknown): Promise<Message> {
    const { text, entities } = await new TelegramMessageEncoder(async payload => payload).send(content as Parameters<typeof h.normalize>[0])
    if (!text.trim()) throw new Error('Telegram 编辑后的文本不能为空')
    const edited = await this.api<WireMessage>('editMessageText', { chat_id: channelId, message_id: Number(messageId), text, entities })
    return { channelId, id: String(edited.message_id), content: edited.text ?? text, elements: [h.text(edited.text ?? text)], userId: this.selfId }
  }
  async createReaction(channelId: string, messageId: string, emoji: string) {
    await this.api('setMessageReaction', { chat_id: channelId, message_id: Number(messageId), reaction: [{ type: 'emoji', emoji }] })
  }
  async deleteReaction(channelId: string, messageId: string, _emoji: string) {
    await this.api('setMessageReaction', { chat_id: channelId, message_id: Number(messageId), reaction: [] })
  }
  internal<T>(action: string, params = {}, options?: { timeoutMs?: number }) {
    return this.api<T>(action, params, options?.timeoutMs)
  }
}
