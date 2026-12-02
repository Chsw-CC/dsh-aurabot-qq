import { themeService } from '../../config/plugin-themes.ts'
import { withCommandLifetime } from '../../pipeline/prompt.ts'
import { listMembership } from '../../../chat/inbound/filter/global-access.ts'
import type { ElementSource } from '../../../types/core/element.ts'
import { acknowledged, knownChannel, withSendTarget } from '../../bot/send-events.ts'
import { broadcastMessages } from '../../bot/instance/protocol.ts'
import { assertTarget } from '../../pipeline/target.ts'
import type { HttpMethod, RouteOptions } from '../kernel/routes.ts'
// 模块拿到的 ctx：只有 v2 能力，没有 v1 的 setup(api) 字段。

import type { AdapterHandle, AdapterSpec } from '../../../types/adapter/adapter.ts'
import type { BotsAccessor, BotLike } from '../../../types/adapter/bot.ts'
import type {
  BotAccessor,
  BroadcastResult,
  CommandArg,
  CommandBuilder,
  LlmFacade,
  PipelineLike,
  PluginContext,
  PluginContextExtras,
  TtsFacade,
  ThinkOptions,
  ChatLogFacade,
  ChatFacade,
  HttpHelpers,
  ModuleSendOptions,
  TextHelpers,
} from '../../../types/plugin/ctx.ts'
import type { CommandOptions, Middleware, MiddlewareOptions, SessionFilter } from '../../../types/plugin/pipeline.ts'
import type { Target } from '../../../types/core/target.ts'
import { botCollection, findBot } from '../../bot/instance/registry.ts'
import { createPluginScope } from './scope.ts'
import { createChatFacade } from './chat-facade.ts'

export type {
  LlmFacade,
  LlmSummaryOptions,
  LlmTextOptions,
  PipelineLike,
  PluginContext,
  PluginContextExtras,
  TtsFacade,
} from '../../../types/plugin/ctx.ts'

/** 内核内部的注册器；插件作者看不到这个对象，只看到它投出来的 ctx。 */
interface KernelApi {
  signal?: AbortSignal
  legacySend?: boolean
  assertActive?: () => void
  id: string
  instanceId?: string
  displayName?: string
  version: string
  apiVersion: number
  dir?: string
  log: PluginContext['logger']
  core: Record<string, any>
  dsh: Record<string, any>
  settings: () => Record<string, any>
  saveSettings: (patch: any) => Record<string, any>
  setConfig: (patch: any) => unknown
  config: () => Record<string, any>
  use: (id: string) => Record<string, any> | null
  lazy: (id: string) => Record<string, any>
  has: (id: string) => boolean
  defineTool: (spec: any) => any
  tool: (builder: any, names?: readonly string[]) => () => void
  on: (event: string, fn: (...args: any[]) => unknown) => () => void
  emit: (event: string, ...args: any[]) => void
  every: (ms: number, fn: () => unknown, label?: string) => () => void
  later: (ms: number, fn: () => unknown) => () => void
  onDispose: (fn: () => unknown) => () => void
  context: (fn: (args: any) => unknown) => () => void
  rule: (fn: any) => () => void
  pluginHome?: () => string
  tempDir: (...parts: string[]) => string
  dataDir: (...parts: string[]) => string
  deliver?: (target: Target, content: ElementSource, transmit: () => Promise<unknown>, options?: ModuleSendOptions) => Promise<unknown>
  proactive: PluginContext['proactive']
  ask: (options: any) => Promise<any>
  scopedThink?: (target: Target, prompt: string, options?: ThinkOptions) => Promise<string>
  scopedCooldown?: (target: Target, key?: string) => { retryAt: number; message?: string } | null
  think: (prompt: string, options?: ThinkOptions) => Promise<string>
  thinkCooldown: (key?: string) => { retryAt: number; message?: string } | null
  chatLog: ChatLogFacade
  http: Pick<HttpHelpers, 'body' | 'raw' | 'query' | 'send'>
  media: PluginContext['media']
  turnFromOwner: (sessionId: string) => boolean
  text: TextHelpers
  route: (path: string, handler: (req: any, res: any) => unknown, options: RouteOptions) => () => void
}

export function createPluginContext(api: KernelApi, extras: PluginContextExtras = {}): PluginContext {
  const ctx = {} as PluginContext
  const value = (key: string, v: unknown) => Object.defineProperty(ctx, key, { enumerable: true, configurable: true, writable: true, value: v })
  const getter = (key: string, get: () => unknown) => Object.defineProperty(ctx, key, { enumerable: true, configurable: true, get })

  const lifetime = api.signal ?? new AbortController().signal
  const scope = createPluginScope(lifetime)
  value('scope', scope)
  value('signal', lifetime)
  value('id', api.id)
  value('instanceId', api.instanceId ?? api.id)
  value('version', api.version)
  value('apiVersion', api.apiVersion)
  getter('baseDir', () => api.pluginHome?.() ?? api.dir ?? '')
  value('pluginDir', api.dir || '')
  // 本插件自己的配置：live 视图，面板存完立刻读到新值
  getter('config', () => api.settings())
  const readRoot = () => (extras.rootConfig ? extras.rootConfig() : api.config())
  const root = {}
  Object.defineProperty(root, 'config', { enumerable: true, get: readRoot })
  value('root', root)
  Object.defineProperty(root, 'update', { enumerable: false, value: (patch: any) => api.setConfig(patch) })

  value('updateConfig', (patch: any, scope = 'plugin') => scope === 'root' ? api.setConfig(patch) : api.saveSettings(typeof patch === 'function' ? patch(api.settings()) : patch))
  value('logger', api.log)
  value('harness', api.dsh)

  const services = extras.services
  value('get', (id: string) => (services?.get(id) as any) ?? (api.use(id) as any))
  const lazyService = (id: string) => new Proxy({}, {
    get: (_t, key) => {
      const impl: any = (services?.get(id) as any) ?? (api.use(id) as any)
      const v = impl?.[key]
      return typeof v === 'function' ? v.bind(impl) : v
    },
    has: (_t, key) => Boolean(((services?.get(id) as any) ?? (api.use(id) as any)) && key in ((services?.get(id) as any) ?? (api.use(id) as any))),
  })
  value('provide', (name: string, impl: any) => {
    if (!services) return () => {}
    api.assertActive?.()
    const off = services.provide(name, impl, api.instanceId ?? api.id)
    api.onDispose(off)
    return off
  })
  value('theme', (id, theme) => ctx.provide(themeService(id, theme), structuredClone(theme)))
  value('require', (name: string) => {
    if (!services) throw new Error('宿主没有提供服务表')
    return services.require(name)
  })
  value('services', {
    get: (name: string) => services?.get(name) ?? null,
    has: (name: string) => Boolean(services?.has(name)),
    require: (name: string) => {
      if (!services) throw new Error('宿主没有提供服务表')
      return services.require(name)
    },
    names: () => services?.names() ?? [],
  })
  value('has', (id: string) => api.has(id))
  value('accessOf', (session: Parameters<PluginContext['accessOf']>[0]) => {
    if (session.authority === 0) return 'blacklisted'
    const membership = listMembership(readRoot().inboundAccess, session.bot, session)
    return membership === 'blacklisted' ? membership : session.authority >= 4 ? 'owner' : membership
  })
  value('lazy', (id: string) => lazyService(id))
  const generation = (name: 'generateImage' | 'generateVideo') => async (prompt, options?) => {
    api.assertActive?.()
    const provider = services?.require(name)
    if (typeof provider?.generate !== 'function') throw new Error('缺少生成服务 ' + name)
    const result = await provider.generate(prompt, options)
    api.assertActive?.()
    if (services.get(name) !== provider) throw new Error('生成服务已经重新加载')
    return result
  }
  const textModel = () => services?.get('llm') ?? extras.llm ?? services?.require('llm')
  value('llm', {
    get config() { return textModel().config },
    generate: (...args) => textModel().generate(...args),
    polish: (...args) => textModel().polish(...args),
    rewrite: (...args) => textModel().rewrite(...args),
    summarize: (...args) => textModel().summarize(...args),
    generateImage: generation('generateImage'),
    generateVideo: generation('generateVideo'),
  })
  getter('voice', () => services?.get('voice') ?? null)
  getter('silk', () => services?.get('silk') ?? null)
  getter('sing', () => services?.get('sing') ?? null)
  getter('model', () => services?.get('database') ?? null)
  getter('database', () => services?.get('database') ?? null)
  type BrowserService = NonNullable<PluginContext['puppeteer']>
  const browserClients = new WeakMap<BrowserService, BrowserService>()
  getter('puppeteer', () => {
    const service = services?.get<BrowserService>('puppeteer')
    if (!service) return null
    let client = browserClients.get(service)
    if (!client) {
      client = {
        executablePath: () => service.executablePath(),
        touch: page => service.touch(page),
        launch: (options = {}) => scope.run(signal => service.launch({ ...options, signal }), options.signal),
      }
      browserClients.set(service, client)
    }
    return client
  })
  const ffmpegClients = new WeakMap<NonNullable<PluginContext['ffmpeg']>, NonNullable<PluginContext['ffmpeg']>>()
  getter('ffmpeg', () => {
    const service = services?.get<NonNullable<PluginContext['ffmpeg']>>('ffmpeg')
    if (!service) return null
    let client = ffmpegClients.get(service)
    if (!client) {
      client = {
        path: () => service.path(),
        run: (args, options = {}) => scope.run(signal => service.run(args, { ...options, signal }), options.signal),
      }
      ffmpegClients.set(service, client)
    }
    return client
  })
  value('defineTool', (spec: any) => api.defineTool(spec))
  value('prompt', (fn: any) => api.context(fn))
  value('rule', (fn: any) => api.rule(fn))

  value('proactive', api.proactive)
  value('background', { think: api.think, cooldown: api.thinkCooldown })
  value('ask', (options: any) => api.ask(options))
  value('think', (prompt: string, options?: ThinkOptions) => api.think(prompt, options).then((out: unknown) => String(out ?? '')))
  value('thinkCooldown', (key?: string) => api.thinkCooldown(key))
  value('chat', createChatFacade(api.core))
  getter('http', () => {
    const service = services?.get('http')
    return service?.client(api.id, api.instanceId ?? api.id, api.assertActive, api.http, api.displayName, lifetime) ?? null
  })
  value('media', { ...api.media, download: (url: string, maxBytes: number) => scope.run(() => api.media.download(url, maxBytes)) })
  value('turnFromOwner', (sessionId: string) => api.turnFromOwner(sessionId))
  value('text', api.text)
  value('tempDir', (...parts: string[]) => api.tempDir(...parts))
  value('dataDir', (...parts: string[]) => api.dataDir(...parts))

  // 定时器随模块卸载自动回收（Cordis 的 effect 语义），不要用裸 setInterval
  value('setInterval', (ms: number, fn: () => unknown, label?: string) => api.every(ms, fn, label))
  value('setTimeout', (ms: number, fn: () => unknown) => api.later(ms, fn))

  // effect：接函数或带 dispose 的对象，统一挂到模块的 dispose 队列
  value('effect', (fn: any) => {
    if (typeof fn === 'function') return api.onDispose(fn)
    const disposable = fn as { dispose?: () => unknown } | null
    return api.onDispose(() => disposable?.dispose?.())
  })

  // on('dispose') 归到卸载队列，其它事件照旧
  value('on', (event: string, fn: (...args: any[]) => unknown) => (event === 'dispose' ? api.onDispose(fn) : api.on(event, fn)))

  if (extras.bots) value('bots', extras.bots)
  value('bot', makeBotAccessor(extras.bots, extras.bot))
  value('emit', (event: string, ...args: any[]) => { api.emit(event, ...args) })
  if (extras.Schema) value('Schema', extras.Schema)
  if (extras.h) value('h', extras.h)
  if (extras.tts) value('tts', extras.tts)
  if (extras.nativePreview) value('nativePreview', extras.nativePreview)

  value('adapter', async (spec: AdapterSpec, config?: unknown) => {
    if (!extras.startAdapter) throw new Error('宿主没有提供适配器注册表')
    const controller = new AbortController()
    let handle: AdapterHandle | undefined
    api.onDispose(() => {
      controller.abort()
      return handle?.dispose()
    })
    controller.signal.throwIfAborted()
    handle = await extras.startAdapter(spec, config, controller.signal)
    if (controller.signal.aborted) {
      await handle.dispose()
      controller.signal.throwIfAborted()
    }
    return handle
  })

  // S5：管线三段。注册即绑定到本模块的卸载队列——模块关了，中间件/指令一起没。
  const pipeline = extras.pipeline
  value('middleware', (fn: Middleware, options?: MiddlewareOptions) => {
    if (!pipeline) return () => {}
    const off = pipeline.use((session, next) => withCommandLifetime(api.signal, () =>
      fn(session, () => withCommandLifetime(undefined, next))), options)
    api.onDispose(off)
    return off
  })
  const registerCommand = (signature: string, handler: (...args: any[]) => unknown, filter?: SessionFilter, meta: CommandOptions = {}) => {
    if (!pipeline) return () => {}
    if (api.settings().registerCommands === false) return () => {}
    const parsed = parseSignature(signature)
    const off = pipeline.command(parsed.name, (...args) => withCommandLifetime(api.signal, () => handler(...args)) as any, { authority: 1, ...meta, filter, module: api.id, instance: api.instanceId })
    api.onDispose(off)
    return off
  }
  const commandBuilder = (signature: string, filter?: SessionFilter): CommandBuilder => {
    const parsed = parseSignature(signature)
    const meta = { description: '', usage: '', alias: [] as string[], authority: 1 }
    let dispose: (() => void) | null = null
    const builder: CommandBuilder = {
      authority(level) {
        if (!Number.isInteger(level) || level < 1 || level > 5) throw new Error('指令权限等级范围是 1 至 5')
        meta.authority = level
        return builder
      },
      description(text) { meta.description = String(text || ''); return builder },
      usage(text) { meta.usage = String(text || ''); return builder },
      alias(...names) { meta.alias.push(...names.map(String)); return builder },
      action(fn) {
        dispose?.()
        const action = (session: any, raw: string, command: string) => {
          const values = parseValues(parsed.args, String(raw ?? ''))
          return (fn as any)({ session, command, args: String(raw ?? ''), options: {} }, ...values)
        }
        const options = { authority: meta.authority, primary: parsed.name, aliases: meta.alias, description: meta.description }
        const offs = [...new Set([parsed.name, ...meta.alias])].map(name => registerCommand(name, action, filter, options))
        dispose = () => offs.forEach(off => off())
        return dispose
      },
      dispose() { dispose?.(); dispose = null },
    }
    return builder
  }
  value('command', ((signature: unknown, handler?: (...args: any[]) => unknown, filter?: SessionFilter) => {
    if (typeof signature !== 'string') {
      throw new TypeError('ctx.command 只接受字符串签名，例如 ctx.command("weather <city:string>")；v1 的对象写法已删除')
    }
    const text = String(signature ?? '').trim()
    if (!text) return () => {}
    if (typeof handler === 'function') return registerCommand(text, handler, filter)
    return commandBuilder(text, filter)
  }) as PluginContext['command'])

  value('commands', (session?: unknown) => pipeline?.list?.(session as any) ?? [])

  getter('tools', () => services?.get<typeof import('../tool-definition.ts').toolService>('tools')?.forPlugin(api.tool))
  value('tool', (builder: unknown, names?: readonly string[]) => api.tool(builder, names))

  const registerRoute = (
    method: HttpMethod,
    path: string,
    handler: (req: any, res: any) => unknown,
    options: { access?: 'panel' | null } = {},
  ) => {
    const access = options.access === undefined ? 'panel' : options.access
    return api.route(path, handler, { method, access })
  }
  value('server', {
    ...api.http,
    get: (path: string, handler: any, options?: any) => registerRoute('GET', path, handler, options),
    post: (path: string, handler: any, options?: any) => registerRoute('POST', path, handler, options),
    put: (path: string, handler: any, options?: any) => registerRoute('PUT', path, handler, options),
    patch: (path: string, handler: any, options?: any) => registerRoute('PATCH', path, handler, options),
    delete: (path: string, handler: any, options?: any) => registerRoute('DELETE', path, handler, options),
  })
  // 页面注册：先统一进宿主的页面表，侧栏按这份表渲染。
  value('page', (page: any) => {
    if (!extras.registerPage) return () => {}
    api.assertActive?.()
    return extras.registerPage(page)
  })

  return installScopes(ctx, api)
}

/** 会话形状的判断只认这几个字段：平台、类型、群/频道号。 */
interface SessionFace {
  platform: string
  type: string
  channelId: string
  guildId?: string
}

function sessionOfEvent(value: unknown): SessionFace | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, any>
  const session = candidate.session && typeof candidate.session === 'object' ? candidate.session : candidate
  if (typeof session.platform === 'string' && typeof session.type === 'string') return session as SessionFace
  if (typeof session.type === 'string') return faceOf(session)
  return null
}

/**
 * 把「会话」压成过滤器要看的几个字段。
 *
 * 真实 `Session` 有 `platform` getter，但管线里的轻量会话只有 `bot.platform`，
 * 两边都要认——不然作用域过滤器在测试桩和定时任务上会静默失效。
 */
function faceOf(value: any): SessionFace {
  return {
    platform: String(value?.platform ?? value?.bot?.platform ?? ''),
    type: String(value?.type ?? ''),
    channelId: String(value?.channelId ?? ''),
    guildId: value?.guildId,
  }
}

/** `ctx.bot()`：不传 id 取第一个上线的；传 id 精确取。 */
function makeBotAccessor(bots?: BotsAccessor, fallback?: BotLike): BotAccessor {
  const list = (): BotLike[] => (bots ? bots.list() : fallback ? [fallback] : [])
  const accessor = ((id?: string, platform?: string) => {
    const all = platform === undefined ? list() : list().filter(bot => bot.platform === platform)
    if (id === undefined || id === null || id === '') {
      return all.find((bot) => bot.status === 'online') ?? all[0]
    }
    return findBot(all, String(id))
  }) as BotAccessor
  Object.defineProperty(accessor, 'list', { value: list })
  return accessor
}

/** 只保留满足条件的机器人；取法（下标 / 调用 / list）保持一致。 */
function filterBots(source: BotsAccessor, keep: (bot: BotLike) => boolean, wrap: (bot: BotLike) => BotLike = bot => bot): BotsAccessor {
  const list = (): BotLike[] => source.list().filter(keep).map(wrap)
  return botCollection(list, (id, platform) => findBot(list(), String(id), platform))
}

async function broadcast(
  send: (target: Target, content: ElementSource, options?: ModuleSendOptions) => Promise<unknown>,
  targets: Target[],
  content: ElementSource,
  options: { timeoutMs?: number } = {},
  assertActive?: () => void,
): Promise<BroadcastResult[]> {
  const results: BroadcastResult[] = []
  for (const target of Array.isArray(targets) ? targets : []) {
    assertActive?.()
    try {
      const receipt = await send(target, content, options)
      if (!acknowledged(receipt)) throw Error('消息未投递')
      results.push({ target, ok: true })
    } catch (error) {
      results.push({ target, ok: false, error: messageOf(error) })
    }
  }
  return results
}

function messageOf(error: unknown): string {
  return String((error as { message?: string })?.message ?? error).slice(0, 300)
}

interface ScopeRules {
  session: (session: SessionFace) => boolean
  platform: (name: string) => boolean
}

const ROOT_RULES: ScopeRules = { session: () => true, platform: () => true }

/** 给 ctx 装上 `platform() / guild() / private()`：每次调用返回一层更窄的视图。 */
function installScopes(ctx: PluginContext, api: KernelApi): PluginContext {
  const scoped = (rules: ScopeRules): PluginContext => {
    // 用属性描述符复制，不走 spread：`root` 是取值器，spread 会把它固化成快照
    const view = Object.create(
      Object.getPrototypeOf(ctx),
      Object.getOwnPropertyDescriptors(ctx),
    ) as PluginContext

    view.middleware = (fn, options) =>
      ctx.middleware((session, next) => (rules.session(faceOf(session)) ? fn(session, next) : next()), options)

    // 指令：过滤交给管线。不匹配时这条消息不算指令，会继续往下走到中间件与模型。
    view.command = ((signature: unknown, handler?: (...args: any[]) => unknown) => {
      const filter = (session: unknown) => rules.session(faceOf(session))
      const base = ctx.command as (...args: any[]) => any
      if (typeof handler === 'function') return base(signature, handler, filter)
      const builder = base(signature, undefined, filter)
      return builder
    }) as PluginContext['command']

    view.on = (event, fn) => {
      if (event === 'dispose') return ctx.on(event, fn)
      return ctx.on(event, (...args: any[]) => {
        const session = sessionOfEvent(args[0])
        if (session && !rules.session(session)) return undefined
        return (fn as (...a: any[]) => unknown)(...args)
      })
    }

    const scopedBots = new WeakMap<BotLike, BotLike>()
    const scopedBot = (bot: BotLike) => {
      let wrapped = scopedBots.get(bot)
      if (wrapped) return wrapped
      wrapped = new Proxy(bot, {
        get(original, key) {
          if (key === 'sendMessage' || key === 'sendPrivateMessage') {
            return (id, content, options) => send({ platform: original.platform, botId: original.id,
              type: key === 'sendPrivateMessage' ? 'private' : knownChannel(original, id)?.type === 'group' ? 'group' : 'channel', id }, content, options, original)
          }
          if (key === 'internal') return original.internal
          if (key === 'broadcast') return (channels: string[], content: unknown, interval?: number) =>
            broadcastMessages(wrapped!, channels, content, interval)
          const member = Reflect.get(original, key, original)
          return typeof member === 'function' ? member.bind(original) : member
        },
      })
      scopedBots.set(bot, wrapped)
      return wrapped
    }
    if (ctx.bots) view.bots = filterBots(ctx.bots, (bot) => rules.platform(bot.platform), scopedBot)
    const fallback = view.bots ? undefined : ctx.bot?.()
    view.bot = makeBotAccessor(view.bots, fallback && rules.platform(fallback.platform) ? fallback : undefined)
    const checkTarget = (target: Target) => {
      api.assertActive?.()
      assertTarget(target)
      if (!rules.session({ platform: target.platform, type: target.type, channelId: target.id })) throw Error('目标不在当前插件作用域内')
    }
    const send = async (destination: Target, content: ElementSource, options?: ModuleSendOptions, expected?: BotLike) => {
      checkTarget(destination)
      const target = { ...destination }
      const bot = ctx.bots?.get(target.botId, target.platform)
      if (expected && bot !== expected) throw Error('机器人实例已更换')
      if (bot?.status !== 'online') throw Error(`没有可用的「${target.platform}」机器人 ${target.botId}`)
      const sendOptions = options && { replyTo: options.replyTo, timeoutMs: options.timeoutMs }
      const transmit = () => withSendTarget(bot, target, () => target.type === 'private'
        ? bot.sendPrivateMessage(target.id, content, sendOptions)
        : bot.sendMessage(target.id, content, sendOptions))
      return api.deliver ? api.deliver(target, content, transmit, options) : transmit()
    }
    const thoughtTarget = async (bot: BotLike, channel: string | Pick<Target, 'id' | 'type'>) => {
      if (!bot || (bot !== view.bots?.get(bot.id, bot.platform) && bot !== ctx.bots?.get(bot.id, bot.platform))) throw Error('请选择当前机器人实例')
      let address: Pick<Target, 'id' | 'type'>
      if (typeof channel !== 'string') address = channel
      else {
        const known = knownChannel(ctx.bots.get(bot.id, bot.platform), channel)
        if (known === null) throw Error('频道 ID 有多个会话，请传入 session.target')
        if (known) { checkTarget(known); return known }
        const info = await bot.getChannel(channel)
        if (info.type === 'direct') {
          const user = (info.raw as { recipient?: { id?: string } })?.recipient?.id
          if (!user) throw Error('适配器尚未提供私聊用户 ID，请传入 session.target')
          address = { type: 'private', id: user }
        } else address = { type: info.guildId === info.id ? 'group' : 'channel', id: channel }
      }
      const target = { id: address.id, type: address.type, botId: bot.id, platform: bot.platform }
      checkTarget(target)
      return target
    }
    view.think = (async (bot: BotLike | string, channel, prompt?, options?) => {
      if (typeof bot === 'string') return ctx.think(bot, channel)
      return api.scopedThink(await thoughtTarget(bot, channel), prompt, options)
    }) as PluginContext['think']
    view.thinkCooldown = ((bot, channel?, key?) => typeof bot === 'object'
      ? thoughtTarget(bot, channel).then(target => api.scopedCooldown(target, key))
      : ctx.thinkCooldown(bot)) as PluginContext['thinkCooldown']
    // 已安装的旧版本仍按原有投递规则发送。
    if (api.legacySend) Object.defineProperty(view, 'sendTo', { value: send, configurable: true })
    view.broadcast = ((bot: any, channels: any, content: any, options?: ModuleSendOptions) => {
      if (Array.isArray(bot)) return broadcast(send, bot, channels, content, api.assertActive)
      if (!bot || (bot !== view.bots?.get(bot.id, bot.platform) && bot !== ctx.bots?.get(bot.id, bot.platform))) throw Error('请选择已连接的机器人')
      const selectedBot = ctx.bots.get(bot.id, bot.platform)
      const targets: Target[] = channels.map(id => {
        const known = knownChannel(ctx.bots.get(bot.id, bot.platform), String(id))
        if (known === null) throw Error('频道 ID 有多个会话')
        return known ?? { platform: bot.platform, botId: bot.id, type: 'channel', id: String(id) }
      })
      return broadcast((target, value, opts) => send(target, value, opts, selectedBot), targets, content, options, api.assertActive)
    }) as PluginContext['broadcast']
    view.chatLog = {
      read(target, day) { checkTarget(target); return api.chatLog.read(target, day) },
      append(target, who, text, userId) { checkTarget(target); return api.chatLog.append(target, who, text, userId) },
    }

    view.platform = (name: string) => scoped({
      session: (session) => rules.session(session) && session.platform === String(name),
      platform: (value) => rules.platform(value) && value === String(name),
    })
    view.guild = (id?: string) => scoped({
      session: (session) =>
        rules.session(session) &&
        (session.type === 'group' || session.type === 'channel') &&
        (!id || session.guildId === String(id) || session.channelId === String(id)),
      platform: rules.platform,
    })
    view.private = () => scoped({
      session: (session) => rules.session(session) && session.type === 'private',
      platform: rules.platform,
    })

    return view
  }

  return scoped(ROOT_RULES)
}

/**
 * 解析指令签名：`'hello <text:string> [times:number]'`
 * - 第一个词是指令名
 * - `<…>` 必填，`[…]` 可选，`名字:类型` 里类型不写就是 string，`text` 表示「吃掉后面整段」
 */
export function parseSignature(signature: string): { name: string; args: CommandArg[] } {
  const text = String(signature || '').trim()
  const match = text.match(/^(\S+)\s*([\s\S]*)$/)
  const name = match?.[1] || text
  const rest = match?.[2] || ''
  const args: CommandArg[] = []
  const token = /<([^>]+)>|\[([^\]]+)\]/g
  let hit: RegExpExecArray | null
  while ((hit = token.exec(rest))) {
    const body = String(hit[1] ?? hit[2] ?? '').trim()
    if (!body) continue
    const [argName, argType] = body.split(':')
    args.push({ name: argName.trim(), type: String(argType || 'string').trim(), required: Boolean(hit[1]) })
  }
  return { name, args }
}

/** 按签名把参数原文切开：text 类型吃掉剩下全部，其它按空白切；number 转数字。 */
export function parseValues(args: CommandArg[], raw: string): any[] {
  if (!args.length) return []
  const out: any[] = []
  let rest = String(raw ?? '').trim()
  for (const arg of args) {
    if (!rest) {
      out.push(undefined)
      continue
    }
    if (arg.type === 'text') {
      out.push(rest)
      rest = ''
      continue
    }
    const match = rest.match(/^(\S+)\s*([\s\S]*)$/)
    const value = match?.[1] ?? ''
    rest = String(match?.[2] ?? '').trim()
    out.push(arg.type === 'number' ? (value === '' ? undefined : Number(value)) : value)
  }
  return out
}
