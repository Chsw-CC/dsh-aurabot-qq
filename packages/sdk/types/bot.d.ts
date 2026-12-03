import type { Element, ElementSource, ConnectedBot, Target } from './platform.js'
import type { BotStatus, Capability, ReplyElements, SendOptions, User, Guild, Channel, GuildMember, Message, MessageQuery, MessagePage, FileRef } from './platform.js'

export declare abstract class MessageEncoder<Result = unknown> {
  send(content: ElementSource): Promise<Result>
  protected prepare(): void | Promise<void>
  protected render(elements: readonly Element[]): Promise<void>
  protected abstract visit(element: Element): void | Promise<void>
  protected abstract flush(): Result | Promise<Result>
}

export interface ModuleSendOptions extends SendOptions {
  proactive?: boolean
  proactiveCause?: string
}

/** 一个已上线的机器人。资源方法对齐 Satori；平台不支持的会抛 UnsupportedApiError。 */
export declare abstract class Bot {
  /** 当前连接允许模型使用的专属标签及其写法。 */
  readonly replyElements?: ReplyElements
  readonly replyConstraints?: string
  readonly nativeActions?: readonly string[]
  abstract readonly id: string
  abstract readonly platform: string
  abstract readonly selfId: string
  abstract readonly status: BotStatus
  abstract supports(capability: Capability, type?: Target['type']): boolean

  protected createMessageEncoder(channelId: string, options?: SendOptions): MessageEncoder
  sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown>
  abstract sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown>

  getSelfId(): string
  getSelf(): Promise<User>
  getUser(userId: string): Promise<User>
  getFriendList(): Promise<User[]>
  getGuild(guildId: string): Promise<Guild>
  getGuildList(): Promise<Guild[]>
  getUserList(guildId: string): Promise<GuildMember[]>
  getChannel(channelId: string, type?: Message['channelType']): Promise<Channel>
  getChannelList(guildId: string): Promise<Channel[]>
  getMessage(channelId: string, messageId: string): Promise<Message>
  getMessagePage(id: string, query?: MessageQuery): Promise<MessagePage>
  getMessageList(id: string, query?: MessageQuery): Promise<Message[]>
  deleteMessage(channelId: string, messageId: string | readonly string[]): Promise<void>
  updateMessage(channelId: string, messageId: string, content: unknown): Promise<Message>
  /** 平台原生调用：QQ 是 OneBot action，Telegram 是 Bot API 方法名。不支持的平台抛错。 */
  /** OneBot 适配器提供的原生协议请求。 */
  _request?<T = any>(action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<T>
  internal<T = any>(action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<T>
  createReaction(channelId: string, messageId: string, emoji: string, channelType?: 'private' | 'group'): Promise<void>
  deleteReaction(channelId: string, messageId: string, emoji: string): Promise<void>
  /** 显示「正在输入」；平台不支持时什么也不做。 */
  sendTyping(channelId: string, type?: Message['channelType']): Promise<void>
  /** 把聊天文件换成可下载地址；拿不到返回空串。 */
  getFileUrl(channelId: string, file: FileRef, type?: Message['channelType']): Promise<string>
}

/** 三种取法：ctx.bots[0] / ctx.bots.get('号') / ctx.bots.list()。 */
export type BotsAccessor = ConnectedBot[] & {
  [sid: `${string}:${string}`]: ConnectedBot | undefined
  get(id: string, platform?: string): ConnectedBot | undefined
  list(): ConnectedBot[]
}
