import { isSendReceipt } from '../bot/send-events.ts'
import { RegistrationConflict } from '../module/conflict.ts'

import type { SessionLike } from '../../types/core/session.ts'
import { deliverMessage, runInteractiveCommand } from './prompt.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import type {
  CommandGrant,
  CommandHandler,
  CommandInfo,
  CommandOptions,
  LlmHandler,
  Middleware,
  MiddlewareOptions,
  Next,
  PipelineConfig,
  PipelineErrorInfo,
  PipelineResult,
  PipelineSession,
} from '../../types/plugin/pipeline.ts'

export type {
  CommandGrant,
  CommandHandler,
  CommandInfo,
  LlmHandler,
  Middleware,
  MiddlewareOptions,
  Next,
  PipelineConfig,
  PipelineErrorInfo,
  PipelineResult,
  PipelineSession,
  StageName,
} from '../../types/plugin/pipeline.ts'

export interface PipelineOptions extends Partial<PipelineConfig> {
  onError?: (info: PipelineErrorInfo) => void

  grant?: CommandGrant
}

export const DEFAULT_CONFIG: PipelineConfig = {
  commandPrefixes: [null, '/'],
  middlewareAfterCommand: false,
}

interface Entry {
  name: string
  kind: 'middleware'
  fn: Middleware
  options: MiddlewareOptions
}

const NOT_CONSUMED: PipelineResult = { handled: false, by: null }

export class Pipeline {
  private readonly entries: Entry[] = []
  private readonly commands = new Map<string, CommandOptions & { handler: CommandHandler }>()
  private llmHandler: LlmHandler | null = null
  private readonly onError?: (info: PipelineErrorInfo) => void
  private grant?: CommandGrant
  private seq = 0
  private readonly executing = new AsyncLocalStorage<boolean>()
  config: PipelineConfig = { ...DEFAULT_CONFIG }

  constructor(options: PipelineOptions = {}) {
    const { onError, grant, ...config } = options
    this.config = { ...DEFAULT_CONFIG, ...config }
    this.onError = onError
    this.grant = grant
  }

  setGrant(grant: CommandGrant | undefined): void {
    this.grant = grant
  }

  list(session?: PipelineSession, instance?: string): CommandInfo[] {
    const out = new Map<string, CommandInfo>()
    for (const [name, entry] of this.commands) {
      const primary = entry.primary || name
      if (out.has(primary)) continue
      const owner = this.commands.get(primary) ?? entry
      if (instance && (owner.instance ?? owner.module) !== instance) continue
      const info = this.infoOf(primary)
      if (session && !(this.matches(primary, session) && this.allowed(session, info))) continue
      out.set(primary, info)
    }
    return [...out.values()]
  }

  private infoOf(name: string): CommandInfo {
    const entry = this.commands.get(name)!
    const primary = entry.primary || name
    const main = this.commands.get(primary) ?? entry
    return {
      name: primary,
      aliases: main.aliases ?? [],
      description: main.description ?? '',
      ...(main.examples?.length && { examples: [...main.examples] }),
      ...(main.usage && { usage: main.usage }),
      authority: main.authority ?? 1,
      module: main.module ?? '',
    }
  }

  private allowed(session: PipelineSession, info: CommandInfo): boolean {
    if ((session.authority ?? 1) >= info.authority) return true
    try {
      return Boolean(this.grant?.(session, info))
    } catch {
      return false
    }
  }

  use(fn: Middleware, options: MiddlewareOptions = {}): () => void {
    const name = options.name || `mw-${++this.seq}`
    if (this.entries.some((e) => e.name === name)) throw new Error(`中间件名「${name}」重复了`)
    const entry: Entry = { name, kind: 'middleware', fn, options }
    const at = options.prepend ? 0 : this.positionOf(options.before, options.after)
    if (at < 0) throw new Error(`before / after 指向的「${options.before || options.after}」不存在`)
    this.entries.splice(at, 0, entry)
    return () => {
      const i = this.entries.indexOf(entry)
      if (i >= 0) this.entries.splice(i, 1)
    }
  }

  command(name: string, handler: CommandHandler, options: CommandOptions = {}): () => void {
    for (const [registered, existing] of this.commands) {
      if (registered.toLowerCase() === name.toLowerCase()) {
        throw new RegistrationConflict(
          '指令',
          name,
          existing.instance || existing.module || 'core',
          options.instance || options.module || 'core',
        )
      }
    }
    const entry = { ...options, handler }
    this.commands.set(name, entry)
    return () => {
      if (this.commands.get(name) === entry) this.commands.delete(name)
    }
  }

  onLlm(handler: LlmHandler): () => void {
    this.llmHandler = handler
    return () => {
      if (this.llmHandler === handler) this.llmHandler = null
    }
  }

  order(): string[] {
    return ['command', ...this.entries.map((e) => e.name), 'llm']
  }

  parseCommand(content: string): { prefix: string | null; command: string; args: string } {
    const text = String(content ?? '')
    for (const prefix of this.config.commandPrefixes) {
      if (prefix === null) continue
      if (prefix && text.startsWith(prefix)) {
        const rest = text.slice(prefix.length).trimStart()
        const { command, args } = splitWord(rest)
        return { prefix, command, args }
      }
    }

    const { command, args } = splitWord(text.trimStart())
    const name = this.commands.has(command) ? command : command.toLowerCase()
    if (this.config.commandPrefixes.includes(null) && this.commands.has(name))
      return { prefix: null, command: name, args }
    return { prefix: null, command: '', args: '' }
  }

  async dispatch(session: PipelineSession): Promise<PipelineResult> {
    if (!this.executing.getStore() && deliverMessage(this, session as SessionLike))
      return { handled: true, by: 'middleware' }

    const parsed = this.findCommand(session)
    if (parsed) {
      const { handler } = this.commands.get(parsed.command)!
      if (!this.allowed(session, this.infoOf(parsed.command))) {
        if (parsed.prefixed) return { handled: true, by: 'command' }
      } else
        try {
          const { waiting, value } = await runInteractiveCommand(
            () => handler(session, parsed.args, parsed.command),
            (error) => this.report('command', error),
          )
          if (waiting || !this.config.middlewareAfterCommand)
            return { handled: true, by: 'command', value: isSendReceipt(value) ? undefined : value }
        } catch (error) {
          this.report('command', error)
          return { handled: true, by: 'command', error: messageOf(error) }
        }
    }

    const result = await this.run(0, session)
    if (result.handled) return result

    if (!this.llmHandler) return NOT_CONSUMED
    try {
      return { handled: true, by: 'llm', value: await this.llmHandler(session) }
    } catch (error) {
      this.report('llm', error)
      return { handled: true, by: 'llm', error: messageOf(error) }
    }
  }

  async execute(session: PipelineSession, text: string): Promise<PipelineResult> {
    if (this.executing.getStore())
      return { handled: false, by: null, error: 'execute 不允许递归调用' }
    return this.executing.run(true, () => this.dispatch(forkSession(session, String(text ?? ''))))
  }

  resolve(content: string): CommandInfo | null {
    const found = this.findCommand({ content: String(content ?? '') }, false)
    return found ? this.infoOf(found.command) : null
  }

  private findCommand(
    session: PipelineSession,
    filtered = true,
  ): { command: string; args: string; prefixed: boolean } | null {
    const text = String(session.content ?? '')

    for (const prefix of this.config.commandPrefixes) {
      if (!prefix) continue
      const head = prefix === '/' && text.startsWith('／') ? '／' : prefix
      if (!text.startsWith(head)) continue
      const found = this.lookup(text.slice(head.length).trimStart(), session, filtered)
      if (found) return { ...found, prefixed: true }
    }

    if (this.config.commandPrefixes.includes(null)) {
      const { command, args } = splitWord(text.trimStart())
      const name = this.matches(command, session, filtered) ? command : command.toLowerCase()
      if (this.matches(name, session, filtered)) return { command: name, args, prefixed: false }
    }
    return null
  }

  private lookup(
    rest: string,
    session: PipelineSession,
    filtered: boolean,
  ): { command: string; args: string } | null {
    const { command, args } = splitWord(rest)
    if (this.matches(command, session, filtered)) return { command, args }
    const lower = command.toLowerCase()
    if (lower !== command && this.matches(lower, session, filtered)) return { command: lower, args }
    const glued = [...this.commands.keys()]
      .filter(
        (name) =>
          /[一-龥]/.test(name) && command.startsWith(name) && this.matches(name, session, filtered),
      )
      .sort((a, b) => b.length - a.length)[0]
    return glued ? { command: glued, args: rest.slice(glued.length).trim() } : null
  }

  private matches(command: string, session: PipelineSession, filtered = true): boolean {
    if (!command || !this.commands.has(command)) return false
    const filter = this.commands.get(command)?.filter
    if (!filter || !filtered) return true
    try {
      return Boolean(filter(session))
    } catch {
      return false
    }
  }

  private async run(index: number, session: PipelineSession): Promise<PipelineResult> {
    if (index >= this.entries.length) return NOT_CONSUMED
    const entry = this.entries[index]
    let downstream: Promise<PipelineResult> | undefined
    let active = true
    const next: Next = () =>
      (downstream ??= active ? this.run(index + 1, session) : Promise.resolve(NOT_CONSUMED))

    try {
      const value = await withTimeout(entry.fn(session, next), entry.options.timeoutMs)

      if (!downstream) return { handled: true, by: 'middleware', value }
      return downstream
    } catch (error) {
      this.report(entry.name, error)
      if (entry.options.onError === 'throw') throw error

      if (hasSent(session)) return { handled: true, by: 'middleware', error: messageOf(error) }
      return downstream ?? this.run(index + 1, session)
    } finally {
      active = false
    }
  }

  private report(stage: string, error: unknown): void {
    try {
      this.onError?.({ stage, error })
    } catch {}
  }

  private positionOf(before?: string, after?: string): number {
    if (before) {
      if (before === 'middleware') return 0
      if (before === 'llm') return this.entries.length
      const i = this.entries.findIndex((e) => e.name === before)
      return i
    }
    if (after) {
      if (after === 'command') return 0
      if (after === 'middleware') return this.entries.length
      const i = this.entries.findIndex((e) => e.name === after)
      return i < 0 ? -1 : i + 1
    }
    return this.entries.length
  }
}

function messageOf(error: unknown): string {
  return String((error as { message?: string })?.message ?? error).slice(0, 300)
}

function hasSent(session: PipelineSession): boolean {
  return Number((session as { sentCount?: number }).sentCount) > 0
}

function forkSession(session: PipelineSession, content: string): PipelineSession {
  if (typeof session.withContent === 'function') return session.withContent(content)
  return Object.assign(Object.create(Object.getPrototypeOf(session)) as PipelineSession, session, {
    content,
  })
}

function splitWord(source: string): { command: string; args: string } {
  const match = source.match(/^(\S+)(?:\s+([\s\S]*))?$/)
  if (!match) return { command: '', args: '' }
  return { command: match[1], args: (match[2] ?? '').trim() }
}

function withTimeout<T>(value: T | Promise<T>, timeoutMs?: number): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return Promise.resolve(value)
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`中间件超时（${timeoutMs}ms）`)), timeoutMs)
    Promise.resolve(value)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
}
