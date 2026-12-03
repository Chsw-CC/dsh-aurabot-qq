/**
 * Bot 契约：一个已上线的机器人实例。
 *
 * 发送与平台资源查询都在 bot 上，适配器只负责把调用翻译成平台 API。
 * 资源方法对齐 Satori：user / guild / channel / message / friend / reaction。
 * 平台不支持的接口由基类抛 UnsupportedApiError，不静默返回空。
 */

import type { Element } from '../core/element.ts'
import type { TargetType } from '../core/target.ts'

export type BotStatus = 'registered' | 'connecting' | 'online' | 'offline' | 'error'

export type Capability =
  | 'text'
  | 'at'
  | 'sharp'
  | 'emoji'
  | 'button'
  | 'a'
  | 'br'
  | 'p'
  | 'b'
  | 'i'
  | 'u'
  | 's'
  | 'spl'
  | 'code'
  | 'sup'
  | 'sub'
  | 'face'
  | 'image'
  | 'voice'
  | 'video'
  | 'file'
  | 'forward'
  | 'markdown'
  | 'html'
  | 'satori'
  | 'quote'
  | `${string}:${string}`
  | 'reaction'

export interface SendOptions {
  /** Author of the incoming message when sending a reply. */
  sourceUserId?: string
  /** Stop pending uploads and subsequent sends when the caller is disposed or a reply is superseded. */
  signal?: AbortSignal
  proactive?: boolean
  proactiveCause?: string
  replyTo?: string
  timeoutMs?: number
}

export interface User {
  id: string
  name?: string
  nick?: string
  avatar?: string
  isBot?: boolean
  raw?: unknown
}

export interface Guild {
  id: string
  name?: string
  avatar?: string
  raw?: unknown
}

export type ChannelType = 'text' | 'voice' | 'category' | 'direct'

export interface Channel {
  id: string
  type: ChannelType
  name?: string
  guildId?: string
  parentId?: string
  raw?: unknown
}

export interface GuildMember {
  user: User
  nick?: string
  roles?: string[]
  joinedAt?: number
  raw?: unknown
}

export interface Message {
  userName?: string
  channelType?: 'private' | 'group' | 'channel'
  id: string
  channelId: string
  userId: string
  content: string
  elements?: Element[]
  createdAt?: number
  raw?: unknown
}

export interface MessagePage {
  data: Message[]
  prev?: string
  next?: string
}

export interface MessageQuery {
  direction?: 'before' | 'after' | 'around'
  /** 默认使用频道 ID。按私聊用户 ID 查询时，由适配器解析直聊频道。 */
  address?: 'channel' | 'user'
  channelType?: Message['channelType']
  limit?: number
  /** 平台分页游标；不传取最近一页。 */
  next?: string
  order?: 'asc' | 'desc'
}

/** 聊天里收到的文件。`id`/`extra` 是平台给的取件凭据，原样交还给 `getFileUrl`。 */
export interface FileRef {
  name: string
  id?: string
  url?: string
  extra?: Record<string, unknown>
}

export interface ReplyElementSpec {
  readonly description: string
  readonly example: string
  readonly attributes?: Readonly<Record<string, string>>
  readonly body?: string
}

export type ReplyElements = Readonly<Record<string, ReplyElementSpec>>

export interface BotLike {
  /** Platform XML elements accepted from model replies on this connection. */
  readonly replyElements?: ReplyElements
  /** 模型选择消息元素时需要知道的额外限制，例如只支持公开图片链接。 */
  readonly replyConstraints?: string
  /** Native actions explicitly supported by the current adapter connection. */
  readonly nativeActions?: readonly string[]
  readonly id: string
  readonly platform: string
  readonly selfId: string
  readonly status: BotStatus
  /** 当前实例能原生发送的元素或动作。已知会话类型时可进一步查询。 */
  supports(capability: Capability, type?: TargetType): boolean

  sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown>
  sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown>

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
  getMessagePage(channelId: string, query?: MessageQuery): Promise<MessagePage>
  getMessageList(channelId: string, query?: MessageQuery): Promise<Message[]>
  deleteMessage(channelId: string, messageId: string | readonly string[]): Promise<void>
  updateMessage(channelId: string, messageId: string, content: unknown): Promise<Message>

  /** 平台原生调用：QQ 是 OneBot action，Telegram 是 Bot API 方法名。没有原生口的平台抛 UnsupportedApiError。 */
  /** OneBot 适配器提供的原生协议请求。 */
  _request?<T = any>(action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<T>
  internal<T = any>(action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<T>

  createReaction(channelId: string, messageId: string, emoji: string, channelType?: 'private' | 'group'): Promise<void>
  deleteReaction(channelId: string, messageId: string, emoji: string): Promise<void>

  /** 显示「正在输入」。平台没有这个能力时什么也不做。 */
  sendTyping(channelId: string, type?: Message['channelType']): Promise<void>
  /** 把聊天文件换成可下载地址；拿不到返回空串。 */
  getFileUrl(channelId: string, file: FileRef, type?: Message['channelType']): Promise<string>
}

export interface BotEvents {
  online: (bot: BotLike) => void
  offline: (bot: BotLike, reason?: string) => void
  error: (bot: BotLike, error: Error) => void
}

/**
 * `ctx.bots` 的取法：
 *
 * ```ts
 * ctx.bots[0]
 * ctx.bots.get('1787850032')
 * ctx.bots.list()
 * ```
 */
type PluginBot = import('./protocol.ts').ConnectedBot
export type BotsAccessor = PluginBot[] & {
  [sid: `${string}:${string}`]: PluginBot | undefined
  get(id: string, platform?: string): PluginBot | undefined
  list(): PluginBot[]
}
