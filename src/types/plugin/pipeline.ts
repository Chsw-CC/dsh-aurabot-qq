export type StageName = 'command' | 'middleware' | 'llm'

export interface PipelineConfig {
  commandPrefixes: Array<string | null>

  middlewareAfterCommand: boolean
}

export interface MiddlewareOptions {
  prepend?: boolean

  name?: string
  before?: string
  after?: string
  timeoutMs?: number
  onError?: 'skip' | 'throw'
}

export type Next = () => Promise<PipelineResult>

export interface PipelineSession {
  readonly authority?: number
  content: string
  bot?: { platform?: string; id?: string }
  type?: string
  guildId?: string

  userId?: string
  channelId?: string

  sentCount?: number

  sentLog?: Array<{ text: string; at: number }>

  withContent?(content: string): PipelineSession
}

export interface PipelineResult {
  handled: boolean

  by: StageName | null
  value?: unknown
  error?: string
}

export type Middleware = (session: PipelineSession, next: Next) => unknown

export interface CommandInfo {
  name: string
  aliases: string[]
  description: string
  examples?: string[]
  usage?: string
  authority: number
  module: string
}

export type CommandGrant = (session: PipelineSession, command: CommandInfo) => boolean

export type CommandHandler = (session: PipelineSession, args: string, command: string) => unknown
export type LlmHandler = (session: PipelineSession) => unknown

export type SessionFilter = (session: PipelineSession) => boolean

export interface CommandOptions {
  authority?: number

  module?: string
  instance?: string

  primary?: string
  aliases?: string[]
  description?: string
  examples?: string[]
  usage?: string

  filter?: SessionFilter
}

export interface PipelineErrorInfo {
  stage: string
  error: unknown
}

export interface PipelineRunner {
  dispatch(session: PipelineSession): Promise<PipelineResult>
  execute(session: PipelineSession, text: string): Promise<PipelineResult>
}
