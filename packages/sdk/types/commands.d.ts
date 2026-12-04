import type { Target } from './platform.js'
import type { Session } from './session.js'

/** 已注册指令的公开描述。 */
export interface CommandInfo {
  name: string
  aliases: string[]
  description: string
  examples?: string[]
  usage?: string
  authority: number
  module: string
}

export interface CommandActionContext {
  session: Session
  command: CommandBuilder
  rawArgs: string
  args: any[]
  next(): unknown
  options: Record<string, any>
}

export interface CommandBuilder {
  readonly name: string
  readonly displayName: string
  subcommand(def: string, config?: import('./platform.js').RuntimeCommandConfig): CommandBuilder
  subcommand(def: string, description: string, config?: import('./platform.js').RuntimeCommandConfig): CommandBuilder
  shortcut(pattern: string | RegExp, config?: import('./platform.js').RuntimeShortcut): this
  before(fn: (context: CommandActionContext, ...values: any[]) => unknown, append?: boolean): this
  authority(level: number): this
  description(text: string): this
  usage(text: string): this
  alias(...names: string[]): this
  option(name: string, syntax: string, config?: import('./platform.js').RuntimeOption): this
  check(fn: (context: CommandActionContext, ...values: any[]) => unknown, append?: boolean): this
  example(text: string): this
  action(fn: (context: CommandActionContext, ...values: any[]) => unknown, prepend?: boolean): this
  dispose(): void
}

export interface ToolContext {
  readonly session?: { readonly authority: number }
  sessionId: string
  level: string
  target?: Target
  /** 当前目标所用机器人的平台账号。系统会话没有此字段。 */
  readonly selfId?: string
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
