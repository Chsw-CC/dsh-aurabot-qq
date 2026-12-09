import { h } from '../../message/element/element.ts'

export const Argv = {
  parse(source: string) {
    const tokens = (source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|“[^”]*”|\S+/g) || []).map(
      (word) =>
        /^(?:"[^]*"|'[^]*'|“[^]*”)$/.test(word)
          ? word.slice(1, -1).replace(/\\(["'\\])/g, '$1')
          : word,
    )
    return { tokens }
  },
}

function convert(value: string, type?: string) {
  if (['integer', 'posint', 'number', 'natural'].includes(type)) {
    const n = Number(value)
    if (
      !Number.isFinite(n) ||
      (type !== 'number' && !Number.isInteger(n)) ||
      (type === 'posint' && n <= 0) ||
      (type === 'natural' && n < 0)
    )
      throw Error('参数需要有效数字')
    return n
  }
  return value
}

export class RuntimeCommand {
  _aliases: Record<string, any> = {}
  _options: Record<string, any> = {}
  _examples: string[] = []
  private checks: Function[] = []
  private actions: Function[] = []
  parent?: RuntimeCommand
  readonly name: string
  readonly config: any
  private declaration: string
  private ctx: any
  constructor(name: string, declaration: string, config: any, ctx: any) {
    Object.assign(this, { name, declaration, config, ctx })
    this._aliases[name] = {}
  }
  alias(...names: string[]) {
    for (const name of names) this._aliases[name] = {}
    return this
  }
  usage(text: string) {
    this.config.usage = text
    return this
  }
  option(name: string, syntax: string, config: any = {}) {
    const flags = syntax.match(/(?:^|\s)(--?[\w-]+)/g)?.map((s) => s.trim()) || []
    this._options[name] = {
      ...config,
      flags: [`--${name}`, ...flags],
      type:
        config.type ||
        /[<\[][^:>\]]+(?::([^>\]]+))?[>\]]/.exec(syntax)?.[1] ||
        (/[<\[]/.test(syntax) ? 'string' : 'boolean'),
    }
    return this
  }
  example(text: string) {
    this._examples.push(text)
    return this
  }
  check(fn: Function, append?: boolean) {
    this.checks[append ? 'push' : 'unshift'](fn)
    return this
  }
  before(fn: Function, append?: boolean) {
    return this.check(fn, append)
  }
  action(fn: Function, prepend?: boolean) {
    this.actions[prepend ? 'unshift' : 'push'](fn)
    return this
  }
  shortcut(pattern, options: any = {}) {
    const matcher = {
      ...options,
      pattern,
      context: this.ctx,
      response: () => [
        h('execute', {}, [
          h.text(this.name + (options.args?.length ? ' ' + options.args.join(' ') : '')),
        ]),
      ],
    }
    this.ctx.$processor._matchers.add(matcher)
    this.ctx.collect('shortcut', () => this.ctx.$processor._matchers.delete(matcher))
    return this
  }
  parse(argv) {
    const positional: string[] = []
    try {
      for (let i = 0; i < argv.tokens.length; i++) {
        const token = argv.tokens[i],
          [flag, ...rest] = token.split('=')
        const pair = Object.entries(this._options).find(([, o]) => o.flags.includes(flag))
        if (!pair) {
          positional.push(token)
          continue
        }
        const [name, opt] = pair
        if (opt.type === 'boolean') argv.options[name] = opt.value ?? true
        else {
          const value = rest.length ? rest.join('=') : argv.tokens[++i]
          if (value == null) throw Error('选项缺少参数：' + flag)
          argv.options[name] = convert(value, opt.type)
        }
      }
      for (const [name, opt] of Object.entries(this._options))
        if (!(name in argv.options) && opt.fallback !== undefined) argv.options[name] = opt.fallback
      for (const arg of this.declaration.matchAll(/([<\[])([^>\]]+)[>\]]/g)) {
        const [, type] = arg[2].split(':')
        if (!positional.length) {
          if (arg[1] === '<') throw Error('缺少参数：' + arg[2])
          break
        }
        argv.args.push(
          type === 'text' ? positional.splice(0).join(' ') : convert(positional.shift(), type),
        )
      }
      argv.args.push(...positional)
    } catch (e) {
      argv.error = e.message
    }
    return argv
  }
  async execute(argv) {
    for (const fn of [...this.checks, ...this.actions]) {
      const result = await fn(argv, ...argv.args)
      if (result !== undefined) return result
    }
  }
  dispose() {
    if (this.ctx.$commander.get(this.name) !== this) return
    this.ctx.$commander._commandList.delete(this)
    this.ctx.emit('command-removed', this)
  }
}
