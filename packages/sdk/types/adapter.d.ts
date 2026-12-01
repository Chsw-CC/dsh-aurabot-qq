import type { Element, Capability, Target } from './platform.js'
import type { Bot, AdapterBot } from './bot.js'

export interface InboundMessage {
  channelName?: string
  type: Target['type']
  channelId: string
  userId: string
  userName?: string
  content?: string
  elements?: Element[]
  messageId?: string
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
  supports?(capability: Capability): boolean
}

export interface AdapterSpec {
  name?: string
  platform: string
  resolvePlatform?(config: unknown): string | undefined
  capabilities?: Capability[]
  connect(config: any, runtime: AdapterRuntime): Promise<AdapterBot>
  disconnect?(bot: AdapterBot, config: any): Promise<void>
}

export declare class UnsupportedApiError extends Error {
  constructor(bot: Pick<Bot, 'platform' | 'id'>, api: string)
  readonly code: 'UNSUPPORTED_API'
}
