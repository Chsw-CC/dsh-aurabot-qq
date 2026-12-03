/**
 * Session 契约：一条入站消息一个实例。
 *
 * 群消息、私聊、定时任务、指令回调都走同一套字段，插件拿到的永远是这些。
 * 所有发送方法都是异步的，调用方一律 `await`。
 */

import type { ConnectedBot as BotLike } from '../adapter/protocol.ts'
import type { SendOptions } from '../adapter/bot.ts'
import type { Element } from './element.ts'
import type { Target, TargetType } from './target.ts'
import type { PipelineResult, PipelineRunner } from '../plugin/pipeline.ts'

export interface MessageQuote {
  id: string
  channelId: string
  userId?: string
  content?: string
  createdAt?: number
  deletedAt?: number
}

export interface MessageEvent {
  id: string
  sn?: number
  type: 'message-created'
  timestamp: number
  login: import('../adapter/protocol.ts').Login
  user: import('../adapter/bot.ts').User
  channel: { id: string; type: 0 | 1; name?: string }
  guild?: { id: string; name?: string }
  message: { id?: string; content: string; elements: Element[]; quote?: MessageQuote }
}

export interface SessionInit {
  eventId?: string
  channelName?: string
  guildName?: string
  author?: import('../adapter/bot.ts').User
  authority?: number
  grant?: (userId: string, level: number) => void
  quote?: MessageQuote
  bot: BotLike
  type: TargetType
  channelId: string
  userId: string
  userName?: string
  content: string
  messageId?: string
  replyTo?: string
  sn?: number
  guildId?: string
  /** 入站元素树；取不到就留空，`content` 是它的纯文本投影。 */
  elements?: Element[]
  raw?: unknown
  timestamp?: number
  /** 挂了管线之后，`session.execute()` 才能用。 */
  pipeline?: PipelineRunner
}

/**
 * 插件侧的 Session 形状。
 *
 * 用接口而不是 Session 类，是为了让宿主可以塞进简化版（定时任务、测试桩），
 * 插件只依赖这份契约，不依赖具体实现。
 */
export interface SessionLike {
  readonly selfId: string
  readonly author: import('../adapter/bot.ts').User
  readonly channelName?: string
  readonly guildName?: string
  readonly event: MessageEvent
  sendQueued(content: unknown, delay?: number): Promise<string[]>
  cancelQueued(delay?: number): void
  readonly authority: number
  authorize(userId: string, level: number): Promise<void>
  readonly quote?: MessageQuote
  readonly bot: BotLike
  readonly type: TargetType
  readonly channelId: string
  readonly userId: string
  readonly userName: string
  readonly content: string
  readonly messageId?: string
  readonly replyTo?: string
  readonly sn?: number
  readonly id?: string
  readonly guildId?: string
  readonly elements: Element[]
  readonly timestamp: number
  readonly target: Target
  readonly platform: string
  readonly isDirect: boolean
  readonly isPrivate: boolean
  /** 发回当前会话：群发群、私聊发私聊。可以多次调用，每次一条独立消息。 */
  send(content: unknown, options?: SendOptions): Promise<string[]>
  /** 主动私聊指定用户，和当前会话在哪儿无关。 */
  sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown>
  /** 主动发到指定频道。 */
  sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown>
  /**
   * 以当前会话身份再发一遍这条消息：会走指令 / 中间件 / 模型三段，该发出去的真发。
   * 等价于「用户又发了这句话」，不是「本地跑一下不发」。
   */
  prompt(timeoutMs: number, options: { elements: true; signal?: AbortSignal; question?: string }): Promise<SessionLike['elements'] | null>
  prompt(timeoutMs?: number, options?: { signal?: AbortSignal; question?: string }): Promise<string | null>
  promptMessage(timeoutMs?: number, options?: { signal?: AbortSignal; accept?: (session: SessionLike) => boolean }): Promise<SessionLike | null>
  execute(text: string): Promise<PipelineResult>
}
