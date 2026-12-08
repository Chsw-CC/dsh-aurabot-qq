import type { ElementSource, ElementFactory, Target } from './platform.js'
import type { BotsAccessor } from './bot.js'
import type { ConnectedBot as Bot, Login } from './platform.js'
import type { Session, MessageDraft, SendEvent, NoticeName, PlatformNotice, Middleware, MiddlewareOptions } from './session.js'
import type { CommandInfo, CommandBuilder, ToolContext, ToolSpec } from './commands.js'
import type { Logger, PageOptions, HostedPageOptions, LlmFacade, TtsFacade, ServerFacade, Services, ManagedBrowser } from './services.js'
import type { AdapterSpec } from './adapter.js'
import type { ChatFacade, ProactiveFacade } from './chat.js'
import type { SchemaField } from './schema.js'

export type Context = Ctx

export type BotRef =
  | string
  | null
  | undefined
  | {
      platform?: string
      botId?: string
      id?: string
      selfId?: string
      adapterInstance?: string
      chatId?: string
      bot?: { platform?: string; botId?: string; id?: string; selfId?: string; adapterInstance?: string }
      target?: { platform?: string; botId?: string }
      chat?: { chatId?: string }
    }

export interface BotScope<C extends Record<string, any> = Record<string, any>> {
  readonly platform: string
  readonly botId: string
  readonly key: string
  readonly adapterInstance?: string
  readonly signal: AbortSignal
  readonly config: C
  readonly ctx: Ctx
  enqueue<T>(task: (scope: BotScope<C>) => T | PromiseLike<T>, options?: { queue?: string }): Promise<T>
  state<T>(name: string, init: (scope: BotScope<C>) => T, dispose?: (value: T) => unknown): T
  dataDir(...parts: string[]): string
  tempDir(...parts: string[]): string
  onDispose(fn: () => unknown): () => void
  dispose(): void
}

export declare function defineTool<T>(spec: {
  outputSchema?: Record<string, unknown>
  name: string
  description: string
  args: SchemaField<T>
  run(args: T): unknown
}): ToolSpec

/**
 * 插件上下文。注册的东西随模块卸载自动回收：
 * 定时器、中间件、指令、工具、路由、页面、服务、机器人，一个都不用自己清。
 */
export interface Ctx extends AuraContext {}

interface AuraContext {
  tools: { define(tool: ToolSpec): () => void }
  readonly scope: Omit<import('./platform.js').RuntimeServices['scope'], 'run' | 'isActive'> & {
    readonly isActive: boolean
    run<T>(work: (signal: AbortSignal) => T | PromiseLike<T>, cancellation?: AbortSignal): Promise<T>
  }
  /** @deprecated Framework APIs inherit the instance lifetime. Use scope.run for native I/O. */
  readonly signal: AbortSignal
  readonly instanceId: string
  readonly id: string
  readonly version: string
  readonly apiVersion: number
  /** 注册控制台配色。ID 以 ext- 开头，插件停用时自动移除。 */
  theme(id: string, theme: { name: string; mode: 'light' | 'dark'; colors: string; dots: string; styles?: Partial<Record<'sidebar' | 'sidebarHeader' | 'breadcrumb' | 'card' | 'activeEntry' | 'headerDecoration' | 'breadcrumbDecoration', Record<string, string>>> }): () => void
  readonly baseDir: string
  readonly pluginDir: string
  /** 本插件配置（活值；面板保存后立刻读到新值）。 */
  readonly config: Record<string, any>
  /** 读取指定机器人在此插件下的有效配置（bot 覆盖优先于全局默认）。 */
  configForBot<C extends Record<string, any> = Record<string, any>>(bot?: BotRef): C
  /** 获取或创建指定机器人的 Cordis 隔离作用域（队列、状态、目录均按 bot 隔离）。 */
  botScope<C extends Record<string, any> = Record<string, any>>(bot?: BotRef): BotScope<C>
  /** 在指定机器人的隔离作用域内按需创建或读取隔离状态/服务。 */
  forBot<T, C extends Record<string, any> = Record<string, any>>(
    bot: BotRef,
    factory: (scope: BotScope<C>) => T,
    options?: { key?: string; dispose?: (value: T) => unknown },
  ): T
  /** 列出本插件当前活跃的全部机器人作用域。 */
  botScopes(): BotScope[]
  /** 释放指定机器人的作用域及其状态。 */
  disposeBotScope(bot: BotRef): boolean
  /** 全局配置：每次读取 ctx.root.config 都获取当前配置。 */
  readonly app: this['root']
  readonly options: Record<string, any>
  readonly root: Ctx & { update(patch: any): unknown }
  updateConfig(patch: Record<string, any> | ((current: Record<string, any>) => Record<string, any>), scope?: 'plugin' | 'root'): Record<string, any>

  readonly logger: Logger & ((name: string) => import('./platform.js').RuntimeLogger)
  /** 定时器随插件卸载自动清。 */
  setInterval(fn: () => unknown, ms: number, label?: string): () => void
  setTimeout(fn: () => unknown, ms: number): () => void
  readonly schema: import('./schema.js').SchemaFactory & {
    set(name: string, provider: import('./schema.js').SchemaField<any> | ((draft: Record<string, unknown>) =>
      import('./schema.js').SchemaField<any> | Promise<import('./schema.js').SchemaField<any>>)): void
  }
  readonly permissions: import('./platform.js').RuntimeServices['permissions']
  sleep(delay: number): Promise<void>
  throttle<A extends unknown[]>(callback: (...args: A) => unknown, delay: number, noTrailing?: boolean): ((...args: A) => void) & { dispose(): void }
  debounce<A extends unknown[]>(callback: (...args: A) => unknown, delay: number): ((...args: A) => void) & { dispose(): void }
  effect<T extends { dispose(): unknown } | (() => unknown)>(setup: (ctx: this, config?: any) => T, config?: any): T

  /** 入站中间件，默认挂在 middleware 段。 */
  middleware(fn: Middleware, options?: boolean | MiddlewareOptions): () => void
  /** 注册不经过 AI 的指令。 */
  command(signature: string, config: import('./platform.js').RuntimeCommandConfig): CommandBuilder
  command(signature: string, description?: string, config?: import('./platform.js').RuntimeCommandConfig): CommandBuilder
  command(signature: string, handler: (session: Session, args: string) => unknown): () => void
  /** 已注册的指令；给了会话就只列它有权用的。 */
  commands(session?: Session): CommandInfo[]
  /** 注册给 AI 调用的工具：用户不能直接触发，要模型自己决定调用并传参。 */
  tool(builder: ToolSpec | ((where: ToolContext) => ToolSpec | ToolSpec[] | null)): () => void
  /** 向系统提醒（reminder）写入插件规则或本轮一次性提醒。 */
  reminder: {
    add(entry: string | ((where: ToolContext) => string | string[] | null | undefined)): () => void
    push(entry: string | ((where: ToolContext) => string | string[] | null | undefined)): () => void
    turn(chatId: string, text: string): () => void
  }
  /** 每轮回复前追加一段上下文（`ctx.reminder.add` 兼容别名）。 */
  prompt(fn: string | ((where: ToolContext) => string | string[] | null | undefined)): () => void
  /** 追加到系统提示的规则行；kind 是 private / group / social。 */
  rule(fn: (kind: string, config: Record<string, any>) => string | string[] | null | undefined): () => void
  defineTool(spec: ToolSpec): any

  server: ServerFacade
  page(options: HostedPageOptions): Promise<{ url: string; dispose: () => void }>
  page(options: PageOptions): () => void

  /** 自定义事件；别的插件 ctx.on(名字) 能收到。 */
  emit(event: string, ...args: any[]): void
  emit(session: object, event: string, ...args: any[]): void
  component(name: string, render: (attrs: Record<string, any>, children: import('./platform.js').Element[], session: Session) => unknown, options?: { session?: boolean }): () => void
  match(pattern: string | RegExp, response: ElementSource | ((session: Session, captures: [string, ...string[]]) => unknown), options?: import('./platform.js').RuntimeMatchOptions): () => void
  readonly registry: import('./platform.js').RuntimeServices['registry']
  readonly lifecycle: import('./platform.js').RuntimeServices['lifecycle']
  readonly timer: import('./platform.js').RuntimeServices['timer']
  readonly reflect: import('./platform.js').RuntimeServices['reflect']
  collect(label: string, dispose: () => void): () => void
  extend(meta?: object): this
  isolate(name: string, label?: symbol): this
  intercept(name: string, config: any): this
  set(name: string, service?: unknown): () => void
  inject(deps: Dependencies, apply: (ctx: this) => unknown): import('./platform.js').PluginFiber
  plugin<C = Record<string, any>>(plugin: (((ctx: this, config: C) => unknown) | (new (ctx: Ctx, config: C) => object) | {
    name?: string; reusable?: boolean; inject?: Dependencies; apply: (ctx: Ctx, config: C) => unknown
  }), config?: C): import('./platform.js').PluginFiber
  before(event: string, listener: (...args: any[]) => unknown, append?: boolean): () => void
  parallel(event: string, ...args: any[]): Promise<void>
  parallel(session: object, event: string, ...args: any[]): Promise<void>
  serial(event: string, ...args: any[]): Promise<unknown>
  serial(session: object, event: string, ...args: any[]): Promise<unknown>
  bail(event: string, ...args: any[]): unknown
  bail(session: object, event: string, ...args: any[]): unknown
  chain(event: string, value: any, ...args: any[]): any
  chain(session: object, event: string, value: any, ...args: any[]): any
  waterfall(event: string, value: any, ...args: any[]): Promise<any>
  waterfall(session: object, event: string, value: any, ...args: any[]): Promise<any>
  once: this['on']
  on(event: 'login-added' | 'login-updated' | 'login-removed', fn: (notice: { bot: Bot; botId: string; platform: string; selfId: string; login: Login; timestamp: number; event: { type: string; timestamp: number; login: Login } }) => unknown): () => void
  on(event: 'message' | 'message-created', fn: (session: Session) => unknown): () => void
  on(event: 'before-parse', fn: (draft: MessageDraft) => unknown): () => void
  on(event: 'chat/quote-source', fn: (request: { target: Target; selfId: string; messageId: string }) => { text: string; at: number } | undefined): () => void
  /** before-send 监听器可原地修改 event.elements 替换发送内容，返回 false 时取消本次发送。 */
  on(event: 'before-send' | 'send', fn: (event: SendEvent) => unknown, options?: boolean | { prepend?: boolean }): () => void
  on(event: NoticeName, fn: (notice: PlatformNotice) => unknown): () => void
  on(event: string, fn: (...args: any[]) => unknown, options?: boolean | { prepend?: boolean }): () => void

  filter(session: Session): boolean
  any(): Ctx
  never(): Ctx
  user(...values: string[]): Ctx
  self(...values: string[]): Ctx
  channel(...values: string[]): Ctx
  platform(...values: string[]): Ctx
  guild(...values: string[]): Ctx
  private(...values: string[]): Ctx
  union(filter: ((session: Session) => boolean) | Ctx): Ctx
  intersect(filter: ((session: Session) => boolean) | Ctx): Ctx
  exclude(filter: ((session: Session) => boolean) | Ctx): Ctx

  get<T = unknown>(id: string): T | null
  /** 另一个模块导出对象的懒代理（对方晚加载也能用）。 */
  lazy<T = unknown>(id: string): T
  has(id: string): boolean
  provide(name: string, impl: any): () => void
  require<T = unknown>(name: string): T
  readonly services: Services
  readonly voice: any
  readonly sing: any
  readonly model: import('minato').Database
  readonly database: import('minato').Database | undefined
  /** 返回原生 Puppeteer Browser，可在调用处指定 puppeteer-core 的 Browser 类型。 */
  readonly puppeteer: {
    executablePath(): string
    launch<B = ManagedBrowser>(options?: object): Promise<B>
    touch(page: object): void
  } | null
  readonly silk: import('./platform.js').SilkService | null
  readonly python: {
    ensureUv(options?: { executable?: string; signal?: AbortSignal }): Promise<string>
    detect(options?: { executable?: string; modules?: string[]; force?: boolean }): { path: string; version: string; modules: Record<string, boolean> } | null
    prepare(directory: string, options?: { version?: string; uv?: string; env?: Record<string, string>; signal?: AbortSignal }): Promise<string>
  } | null
  readonly ffmpeg: {
    path(): string
    run(args: string[], options?: { timeoutMs?: number; signal?: AbortSignal; cwd?: string }): Promise<{ stdout: Uint8Array; stderr: Uint8Array }>
  } | null

  /** 宿主注入的消息元素工厂，无需导入。 */
  readonly h: ElementFactory
  readonly llm: LlmFacade
  /** 宿主注入；未装语音模块时为空。 */
  readonly tts?: TtsFacade
  /** 聊天中枢。 */
  readonly chat: ChatFacade
  /** 出站治理：主动消息先过档位与预算。 */
  readonly proactive: ProactiveFacade
  /** DeepSeek Harness 原生 ctx。 */
  readonly harness: Record<string, any>
  readonly bots: BotsAccessor
  broadcast(channels: readonly string[], content: ElementSource, forced?: boolean): Promise<string[]>
  broadcast(content: ElementSource, forced?: boolean): Promise<string[]>
  broadcastTo(bot: Bot, channels: readonly string[], content: ElementSource, options?: { timeoutMs?: number }): Promise<Array<{ target: Target; ok: boolean; error?: string }>>
  adapter(spec: AdapterSpec, config?: unknown): Promise<{ bot: Bot; dispose(): Promise<void> }>

  ask(options: any): Promise<any>
  /** 以她的人格跑一轮后台会话（不发到聊天），返回正文。 */
  readonly background: {
    think(prompt: string, options?: { title?: string; key?: string; timeoutMs?: number; noTools?: boolean; level?: string }): Promise<string>
    cooldown(key?: string): { retryAt: number; message?: string } | null
  }
  think(bot: Bot, channel: string | Pick<Target, 'type' | 'id'>, prompt: string, options?: { title?: string; key?: string; timeoutMs?: number; noTools?: boolean; level?: string }): Promise<string>
  /** 后台会话在退避期时返回重试时间，否则 null。 */
  thinkCooldown(bot: Bot, channel: string | Pick<Target, 'type' | 'id'>, key?: string): Promise<{ retryAt: number; message?: string } | null>
  readonly chatLog: {
    read(target: Target, day: string): Promise<Array<{ t: number; target: Target; who: string; text: string; userId?: string; forgottenAt?: number }>>
    append(target: Target, who: string, text: string, userId?: string): Promise<boolean>
  }
  /** 工具执行时：这一轮说话的人是不是全是主人（sessionId 来自工具工厂的 where）。 */
  turnFromOwner(sessionId: string): boolean
  readonly text: {
    clean(value: unknown, label?: string): string
    isSilence(value: unknown): boolean
    sent(receipt: unknown): boolean
  }
  readonly http: (import('./platform.js').PluginHttp & {
    request: import('./platform.js').PluginHttp
    fetch(url: string | URL, init?: RequestInit): Promise<Response>
    body(req: any): Promise<Record<string, any>>
    raw(req: any, maxBytes: number): Promise<Buffer>
    query(req: any): Record<string, string>
    send(res: any, status: number, body: unknown, type?: string): void
  }) | undefined
  readonly media: { download(url: string, maxBytes: number): Promise<Buffer>; inspect(bytes: Buffer): { width: number; height: number; mime: string } }
  accessOf(session: Session): 'owner' | 'blacklisted' | 'whitelisted' | 'ordinary'
  /** 本插件的数据目录（已建好）。 */
  dataDir(...parts: string[]): string
  /** 本插件实例的系统临时目录，可再生成的缓存放在这里。 */
  tempDir(...parts: string[]): string
}

/** 插件入口：使用具名导出。 */
export interface PluginModule<C = any> {
  name?: string
  version?: string
  description?: string
  /** 在配置页顶部展示的 Markdown 使用说明。 */
  usage?: string
  /** adapter = 适配器插件。 */
  kind?: 'plugin' | 'adapter' | 'service'
  /** 允许多份配置（适配器默认 true）。 */
  reusable?: boolean
  inject?: Dependencies
  reloadOnConfig?: boolean
  config?: unknown
  Config?: unknown
  apply(ctx: Ctx, config: C): unknown
}

type Dependencies = readonly string[] | Record<string, { required: boolean } | readonly string[]>
