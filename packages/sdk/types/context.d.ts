import type { ElementSource, ElementFactory, Target } from './platform.js'
import type { BotsAccessor } from './bot.js'
import type { ConnectedBot as Bot, Login } from './platform.js'
import type { Session, MessageDraft, SendEvent, NoticeName, PlatformNotice, Middleware, MiddlewareOptions } from './session.js'
import type { CommandInfo, CommandBuilder, ToolContext, ToolSpec } from './commands.js'
import type { Logger, PageOptions, LlmFacade, TtsFacade, ServerFacade, Services, ManagedBrowser } from './services.js'
import type { AdapterSpec } from './adapter.js'
import type { ChatFacade, ProactiveFacade } from './chat.js'
import type { SchemaField } from './schema.js'

export type Context = Ctx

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
export interface Ctx {
  tools: { define(tool: ToolSpec): () => void }
  readonly scope: {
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
  /** 全局配置：每次读取 ctx.root.config 都获取当前配置。 */
  readonly root: { readonly config: Record<string, any>; update(patch: any): unknown }
  updateConfig(patch: Record<string, any> | ((current: Record<string, any>) => Record<string, any>), scope?: 'plugin' | 'root'): Record<string, any>

  readonly logger: Logger
  /** 定时器随插件卸载自动清。 */
  setInterval(ms: number, fn: () => unknown, label?: string): () => void
  setTimeout(ms: number, fn: () => unknown): () => void
  effect(fn: () => unknown): () => void

  /** 入站中间件，默认挂在 middleware 段。 */
  middleware(fn: Middleware, options?: MiddlewareOptions): () => void
  /** 注册不经过 AI 的指令。 */
  command(signature: string): CommandBuilder
  command(signature: string, handler: (session: Session, args: string) => unknown): () => void
  /** 已注册的指令；给了会话就只列它有权用的。 */
  commands(session?: Session): CommandInfo[]
  /** 注册给 AI 调用的工具：用户不能直接触发，要模型自己决定调用并传参。 */
  tool(builder: ToolSpec | ((where: ToolContext) => ToolSpec | ToolSpec[] | null)): () => void
  /** 每轮回复前追加一段上下文。 */
  prompt(fn: (where: ToolContext) => string | null | undefined): () => void
  /** 追加到系统提示的规则行；kind 是 private / group / social。 */
  rule(fn: (kind: string, config: Record<string, any>) => string | string[] | null | undefined): () => void
  defineTool(spec: ToolSpec): any

  server: ServerFacade
  page(options: PageOptions): () => void

  /** 自定义事件；别的插件 ctx.on(名字) 能收到。 */
  emit(event: string, ...args: any[]): void
  on(event: 'login-added' | 'login-updated' | 'login-removed', fn: (notice: { bot: Bot; botId: string; platform: string; selfId: string; login: Login; timestamp: number; event: { type: string; timestamp: number; login: Login } }) => unknown): () => void
  on(event: 'message' | 'message-created', fn: (session: Session) => unknown): () => void
  on(event: 'before-parse', fn: (draft: MessageDraft) => unknown): () => void
  /** before-send 监听器返回 false 时取消本次发送。 */
  on(event: 'before-send' | 'send', fn: (event: SendEvent) => unknown): () => void
  on(event: NoticeName, fn: (notice: PlatformNotice) => unknown): () => void
  on(event: string, fn: (...args: any[]) => unknown): () => void

  /** 只处理这个平台的消息：ctx.platform('telegram').middleware(...)。返回同一 ctx 的收窄视图。 */
  platform(name: string): Ctx
  /** 只处理群 / 频道消息；给了 id 就再收窄到这一个。 */
  guild(id?: string): Ctx
  /** 只处理私聊。 */
  private(): Ctx

  get<T = unknown>(id: string): T | null
  /** 另一个模块导出对象的懒代理（对方晚加载也能用）。 */
  lazy<T = unknown>(id: string): T
  has(id: string): boolean
  provide(name: string, impl: any): () => void
  require<T = unknown>(name: string): T
  readonly services: Services
  readonly voice: any
  readonly sing: any
  readonly model: import('minato').Database | null
  readonly database: import('minato').Database | null
  /** 返回原生 Puppeteer Browser，可在调用处指定 puppeteer-core 的 Browser 类型。 */
  readonly puppeteer: {
    executablePath(): string
    launch<B = ManagedBrowser>(options?: object): Promise<B>
    touch(page: object): void
  } | null
  readonly silk: ((absolutePath: string) => Promise<string>) | null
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
  readonly bot: {
    (id?: string, platform?: string): Bot | undefined
    list(): Bot[]
  }
  readonly bots: BotsAccessor
  broadcast(bot: Bot, channels: readonly string[], content: ElementSource, options?: { timeoutMs?: number }): Promise<Array<{ target: Target; ok: boolean; error?: string }>>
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
  readonly http: {
    request: import('./platform.js').PluginHttp
    fetch(url: string | URL, init?: RequestInit): Promise<Response>
    get(url: string | URL, init?: RequestInit): Promise<Response>
    post(url: string | URL, init?: RequestInit): Promise<Response>
    put(url: string | URL, init?: RequestInit): Promise<Response>
    patch(url: string | URL, init?: RequestInit): Promise<Response>
    delete(url: string | URL, init?: RequestInit): Promise<Response>
    head(url: string | URL, init?: RequestInit): Promise<Response>
    body(req: any): Promise<Record<string, any>>
    raw(req: any, maxBytes: number): Promise<Buffer>
    query(req: any): Record<string, string>
    send(res: any, status: number, body: unknown, type?: string): void
  } | null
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
  /** adapter = 适配器插件。 */
  kind?: 'plugin' | 'adapter' | 'service'
  /** 允许多份配置（适配器默认 true）。 */
  reusable?: boolean
  inject?: readonly string[]
  reloadOnConfig?: boolean
  config?: unknown
  Config?: unknown
  apply(ctx: Ctx, config: C): unknown
}
