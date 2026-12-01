// Session：一条入站消息一个实例。
// 群消息、私聊、定时任务、指令回调都走同一个工厂，插件拿到的永远是这一套字段。
// 所有发送方法都是异步的，调用方一律 await。

import { randomUUID } from 'node:crypto'
import { enqueueSend, cancelSends } from './send-queue.ts'
import { loginSnapshot } from '../bot/instance/protocol.ts'
import type { MessageEvent } from '../../types/core/session.ts'
import type { ConnectedBot as BotLike } from '../../types/adapter/protocol.ts'
import type { SendOptions, User } from '../../types/adapter/bot.ts'
import type { Element, ElementSource } from '../../types/core/element.ts'
import type { PipelineResult, PipelineRunner } from '../../types/plugin/pipeline.ts'
import type { MessageQuote, SessionInit, SessionLike } from '../../types/core/session.ts'
import type { Target, TargetType } from '../../types/core/target.ts'
import { acknowledged, sentIds, observeChannel, withSendSession } from '../bot/send-events.ts'
import { targetOfBot } from '../bot/index.ts'
import type { InboundMessage } from '../../types/adapter/adapter.ts'
import { assertCommandActive, waitForMessage } from './prompt.ts'
import { h, isElement, normalize, toText } from '../message/element/element.ts'

export type { SessionInit, SessionLike } from '../../types/core/session.ts'

export interface ExecuteResult {
  handled: boolean
  value?: unknown
}

/** 出站回写的上限：只带最近几条、每条不超 300 字，免得把整段刷屏塞进模型上下文。 */
export const SENT_LOG_MAX = 5
export const SENT_TEXT_MAX = 300

/** 发出去的内容压成一行文字（元素树取纯文本）。 */
function sentTextOf(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (isElement(content) || Array.isArray(content)) {
    try {
      return toText(content as never).trim()
    } catch {
      return ''
    }
  }
  return String(content ?? '').trim()
}

function replyContent(content: unknown, sender: string): unknown {
  if (typeof content === 'string' ? !/<poke\b/i.test(content) :
    !isElement(content) && !(Array.isArray(content) && content.every(isElement))) return content
  const elements = normalize(content as ElementSource)
  if (!h.select(elements, el => el.type === 'poke' && !el.attrs.id).length) return content
  const address = (el: Element): Element => {
    if (el.type === 'poke' && !el.attrs.id) return h.poke(sender)
    return el.children ? h(el.type, el.attrs, el.children.map(address)) : el
  }
  return elements.map(address)
}

export class Session implements SessionLike {
  readonly author: User
  readonly channelName?: string
  readonly guildName?: string
  readonly event: MessageEvent
  get selfId() { return this.bot.selfId }
  readonly authority: number
  private readonly grant?: SessionInit['grant']
  readonly bot: BotLike
  readonly type: TargetType
  readonly channelId: string
  readonly userId: string
  readonly userName: string
  readonly content: string
  reparsed = false
  readonly sn?: number
  readonly messageId?: string
  get id() { return this.messageId }
  readonly guildId?: string
  readonly elements: Element[]
  readonly timestamp: number
  readonly raw?: unknown
  readonly quote?: MessageQuote
  readonly parent?: Session
  readonly target: Target
  readonly pipeline?: PipelineRunner

  /**
   * 这条会话往外发过几次（含失败的尝试）。
   *
   * 管线用它判断「中间件是不是已经认领了这条消息」：发过东西才炸的中间件，
   * 不该让消息继续落到模型，否则用户会收到两条。
   */
  sentCount = 0

  /**
   * 这条会话已经发出去的内容（新的在末尾），上限 {@link SENT_LOG_MAX} 条 / 每条 {@link SENT_TEXT_MAX} 字。
   *
   * 用途是「出站回写」：中间件或指令在交给模型之前先回了一句，模型这一轮得知道
   * 自己已经说过什么，才不会重复一遍。宿主在进模型前把它写进聊天流水并清空。
   */
  readonly sentLog: Array<{ text: string; at: number }> = []

  constructor(init: SessionInit, parent?: Session) {
    this.grant = parent?.grant ?? init.grant
    this.authority = parent?.authority ?? init.authority ?? 1
    this.quote = init.quote
    this.raw = init.raw
    this.parent = parent
    this.bot = init.bot
    this.type = init.type
    this.channelId = init.channelId
    this.userId = init.userId
    this.userName = init.userName ?? ''
    this.content = init.content
    this.messageId = init.messageId
    this.sn = init.sn
    this.guildId = init.guildId
    this.elements = init.elements ?? (init.content ? [h.text(init.content)] : [])
    this.timestamp = init.timestamp ?? Date.now()
    this.target = targetOfBot(init.bot, init.type, init.type === 'private' ? init.userId : init.channelId)
    this.pipeline = init.pipeline
    this.author = init.author ?? parent?.author ?? { id: this.userId, name: this.userName }
    this.channelName = init.channelName ?? parent?.channelName
    this.guildName = init.guildName ?? parent?.guildName
    this.event = parent?.event ?? {
      id: init.eventId ?? randomUUID(), sn: init.sn, type: 'message-created', timestamp: this.timestamp,
      login: loginSnapshot(this.bot), user: this.author,
      channel: { id: this.channelId, type: this.isDirect ? 1 : 0, name: this.channelName },
      guild: this.guildId ? { id: this.guildId, name: this.guildName } : undefined,
      message: { id: this.messageId, content: this.content, elements: this.elements, quote: this.quote },
    }
  }

  async authorize(userId: string, level: number): Promise<void> {
    if (!this.grant) throw new Error('此会话没有授权能力')
    await this.grant(userId, level)
  }

  get platform(): string {
    return this.bot.platform
  }

  get isDirect(): boolean { return this.type === 'private' }

  get isPrivate(): boolean {
    return this.type === 'private'
  }

  /** 发回当前会话（群发群、私聊发私聊）。可以多次调用，每次都是一条独立消息。 */
  async send(content: unknown, options?: SendOptions): Promise<string[]> {
    assertCommandActive()
    this.sentCount += 1
    const reply = replyContent(content, this.userId)
    const result = await withSendSession(this, () => this.type === 'private'
      ? this.bot.sendPrivateMessage(this.userId, reply, options)
      : this.bot.sendMessage(this.channelId, reply, options))
    if (acknowledged(result)) this.rememberSent(content)
    return sentIds(result)
  }

  /** 主动私聊指定用户，和当前会话在哪儿无关。 */
  sendQueued(content: unknown, delay = 0) {
    return enqueueSend(this.bot, this.target, () => this.send(content), delay)
  }

  cancelQueued(delay = 0) {
    cancelSends(this.bot, this.target, delay)
  }

  async sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown> {
    assertCommandActive()
    this.sentCount += 1
    const result = await this.bot.sendPrivateMessage(userId, content, options)
    if (acknowledged(result)) this.rememberSent(content)
    return result
  }

  /** 主动发到指定频道。 */
  async sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown> {
    assertCommandActive()
    this.sentCount += 1
    const result = await this.bot.sendMessage(channelId, content, options)
    if (acknowledged(result)) this.rememberSent(content)
    return result
  }

  /** 记一条已发送内容；发失败了不会走到这里（调用方 await 抛错），所以流水里不会有没发出去的话。 */
  private rememberSent(content: unknown): void {
    const text = sentTextOf(content)
    if (!text) return
    this.sentLog.push({ text: text.slice(0, SENT_TEXT_MAX), at: Date.now() })
    while (this.sentLog.length > SENT_LOG_MAX) this.sentLog.shift()
  }

  /**
   * 以当前会话身份本地跑一遍管线：等价于「这条消息又发了一次」。
   * 会经过指令 / 中间件 / 模型三段，该发出去的就真发。
   */
  promptMessage(timeoutMs = 30000, options: { signal?: AbortSignal; accept?: (session: SessionLike) => boolean } = {}) {
    if (!this.pipeline) throw Error('当前会话没有消息管线')
    return waitForMessage(this.pipeline, this, timeoutMs, options)
  }

  prompt(timeoutMs: number, options: { elements: true; signal?: AbortSignal; question?: string }): Promise<SessionLike['elements'] | null>
  prompt(timeoutMs?: number, options?: { signal?: AbortSignal; question?: string }): Promise<string | null>
  async prompt(timeoutMs = 30000, options: { elements?: boolean; signal?: AbortSignal; question?: string } = {}) {
    const cancelSend = options.question === undefined ? undefined : new AbortController()
    const signal = cancelSend && options.signal ? AbortSignal.any([options.signal, cancelSend.signal]) : cancelSend?.signal ?? options.signal
    const pending = this.promptMessage(timeoutMs, { signal })
    if (options.question !== undefined) {
      try { await this.send(options.question) }
      catch (error) { cancelSend.abort(); throw error }
    }
    const reply = await pending
    return options.elements ? reply?.elements ?? null : reply?.content ?? null
  }

  async execute(text: string): Promise<PipelineResult> {
    if (!this.pipeline) throw new Error('当前会话没有挂管线，execute 不可用')
    return this.pipeline.execute(this, text)
  }

  /**
   * 同一条身份、换一条内容。给 `execute()` 用。
   *
   * 必须是真构造：只复制字段（`{...session}` / `Object.assign`）会把类实例变成普通对象，
   * 中间件拿到的 `send` / `platform` 之类全都没了。
   */
  withContent(content: string): Session {
    return new Session({
      bot: this.bot,
      type: this.type,
      channelId: this.channelId,
      userId: this.userId,
      userName: this.userName,
      content,
      guildId: this.guildId,
      pipeline: this.pipeline,
    }, this)
  }
}

export function inboundSession(bot: BotLike, message: InboundMessage, pipeline: PipelineRunner, quote?: MessageQuote, authority = 1, grant?: SessionInit['grant']): Session {
  const elements = message.elements?.length ? normalize(message.elements) : undefined
  const content = message.content ?? (elements ? toText(elements) : '')
  const session = new Session({ ...message, bot, pipeline, authority, grant, elements, content, quote, userName: message.userName ?? message.userId })
  observeChannel(bot, message.channelId, session.target)
  return session
}

/** 定时任务等没有真实入站消息的场景，用这个造一个 Session。 */
export function createSystemSession(bot: BotLike, type: TargetType, channelId: string, userId = bot.selfId): Session {
  return new Session({ bot, type, channelId, userId, content: '' })
}
