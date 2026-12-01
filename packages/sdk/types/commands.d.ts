import type { Target } from './platform.js'
import type { Session } from './session.js'

/** 已注册指令的公开描述。 */
export interface CommandInfo {
  name: string
  aliases: string[]
  description: string
  authority: number
  module: string
}

export interface CommandActionContext {
  session: Session
  command: string
  args: string
  options: Record<string, any>
}

export interface CommandBuilder {
  authority(level: number): this
  description(text: string): this
  usage(text: string): this
  alias(...names: string[]): this
  /** 注册并返回卸载函数。返回值是 action 的返回值。 */
  action(fn: (context: CommandActionContext, ...values: any[]) => unknown): () => void
  dispose(): void
}

export interface ToolContext {
  readonly session?: { readonly authority: number }
  sessionId: string
  level: string
  target?: Target
}

export interface ToolSpec {
  outputSchema?: Record<string, unknown>
  name: string
  description: string
  /** JSON Schema 的 properties。 */
  properties?: Record<string, any>
  required?: string[]
  parameters?: { type: 'object'; properties?: Record<string, unknown>; required?: string[] }
  execute(args: any, exec?: any): unknown
}
