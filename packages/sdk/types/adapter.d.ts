import type { Element, Target } from './platform.js'
import type { ConnectedBot as Bot, AdapterBot } from './platform.js'

export interface InboundMessage {
  guildName?: string
  eventId?: string
  author?: import('./platform.js').User
  channelName?: string
  type: Target['type']
  channelId: string
  userId: string
  userName?: string
  content?: string
  elements?: Element[]
  messageId?: string
  /** 此入站消息要求回包发往的父消息或线程 ID。 */
  replyTo?: string
  sn?: number
  guildId?: string
  timestamp?: number
  raw?: unknown
}

export interface AdapterRuntime {
  readonly signal?: AbortSignal
  platform: string
  log(message: string): void
  emitMessage(message: InboundMessage): void
  statusChanged?(reason?: string): void
  emitEvent?(event: string, payload: unknown): void
  speak?(text: string): Promise<string>
}

export interface AdapterSpec {
  /** 可投递的标准事件；省略表示上游没有声明。 */
  events?: readonly string[]
  name?: string
  platform: string
  resolvePlatform?(config: unknown): string | undefined
  connect(config: any, runtime: AdapterRuntime): Promise<AdapterBot>
  disconnect?(bot: AdapterBot, config: any): Promise<void>
}

export declare class UnsupportedApiError extends Error {
  constructor(bot: Pick<Bot, 'platform' | 'id'>, api: string)
  readonly code: 'UNSUPPORTED_API'
}
