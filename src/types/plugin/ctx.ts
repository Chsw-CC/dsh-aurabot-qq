/**
 * 插件上下文（`ctx`）契约：AuraBot 插件能碰到的全部能力都写在这里。
 *
 * 插件只写 `apply(ctx, config)`，
 * 能力从 ctx 上取，注册的东西随模块卸载自动回收。
 */

import type { BotsAccessor, BotLike, SendOptions } from '../adapter/bot.ts'
import type { AdapterHandle, AdapterSpec } from '../adapter/adapter.ts'
import type { Element, ElementFactory, ElementSource } from '../core/element.ts'
import type { CommandInfo, CommandOptions, Middleware, MiddlewareOptions, PipelineSession, SessionFilter } from './pipeline.ts'
import type { SessionLike } from '../core/session.ts'
import type { Target } from '../core/target.ts'
import type { BotRef } from '../../core/config/bot-overrides.ts'
import type { BotScope } from '../../core/module/context/bot-scope.ts'

/** 一条广播的结果：谁发成了、谁没发成、为什么。 */
export interface ModuleSendOptions extends SendOptions {
  proactive?: boolean
  proactiveCause?: string
}

export interface BroadcastResult {
  target: Target
  ok: boolean
  error?: string
}

/** 文本改写类调用的通用参数。 */
export interface LlmTextOptions {
  /** 追加的语气 / 风格要求，例如「保持原意，更口语一点」。 */
  instruction?: string
  /** 输出上限，默认由实现决定。 */
  maxTokens?: number
  temperature?: number
  /** 指定模型；不写就跟随面板设置。 */
  model?: { provider: string; model: string }
}

export interface LlmSummaryOptions extends LlmTextOptions {
  /** 摘要长度上限（字），默认 200。 */
  maxLength?: number
}

/** 指令签名里解析出来的一个参数。 */
export interface CommandArg {
  name: string
  /** 参数类型：string / number / text（text = 后面整段话）。 */
  type: string
  required: boolean
}

/** 指令回调拿到的上下文。 */
export interface CommandActionContext {
  session: any
  /** 命中的指令名（第一个词）。 */
  command: CommandBuilder
  /** 指令后面那一整段原文。 */
  rawArgs: string
  args: any[]
  next(): unknown
  options: Record<string, any>
}

/**
 * `ctx.command('名字 <参数>')` 返回的构造器。
 *
 * action 支持链式注册，调用 dispose 撤销指令。
 */
export interface CommandBuilder {
  readonly name: string
  readonly displayName: string
  subcommand(def: string, config?: import('./runtime-api.ts').RuntimeCommandConfig): CommandBuilder
  subcommand(def: string, description: string, config?: import('./runtime-api.ts').RuntimeCommandConfig): CommandBuilder
  shortcut(pattern: string | RegExp, config?: import('./runtime-api.ts').RuntimeShortcut): this
  before(fn: (context: CommandActionContext, ...values: any[]) => unknown, append?: boolean): this
  authority(level: number): this
  description(text: string): this
  usage(text: string): this
  alias(...names: string[]): this
  option(name: string, syntax: string, config?: import('./runtime-api.ts').RuntimeOption): this
  check(fn: (context: CommandActionContext, ...values: any[]) => unknown, append?: boolean): this
  example(text: string): this
  action(fn: (context: CommandActionContext, ...values: any[]) => unknown, prepend?: boolean): this
  /** 手动撤销（一般不用，模块卸载会自动撤）。 */
  dispose(): void
}

/** `ctx.server.get/post` 的处理函数，参数就是 Node 的 req/res。 */
export type RouteHandler = (req: any, res: any) => unknown

/**
 * `ctx.server`：给面板加接口。
 *
 * 默认带 `access: 'panel'`（复用宿主的回环 / 可信代理 / Host / CSRF 闸），
 * 确实要对外开放时传 `{ access: null }`，自己在处理函数里验签。
 */
export interface ServerFacade extends Pick<HttpHelpers, 'body' | 'raw' | 'query' | 'send'> {
  get(path: string, handler: RouteHandler, options?: { access?: 'panel' | null }): () => void
  post(path: string, handler: RouteHandler, options?: { access?: 'panel' | null }): () => void
  put(path: string, handler: RouteHandler, options?: { access?: 'panel' | null }): () => void
  patch(path: string, handler: RouteHandler, options?: { access?: 'panel' | null }): () => void
  delete(path: string, handler: RouteHandler, options?: { access?: 'panel' | null }): () => void
}

export interface GenerateImageOptions {
  shape?: 'square' | 'portrait' | 'landscape' | 'wide'
  size?: string
  count?: number
  format?: 'static' | 'gif'
  references?: Uint8Array[]
}

export interface GenerateVideoOptions {
  seconds?: number
  firstFrame?: Uint8Array
}

export type GenerateImage = (prompt: string, options?: GenerateImageOptions) => Promise<Element[]>
export type GenerateVideo = (prompt: string, options?: GenerateVideoOptions) => Promise<Element>

export interface ChatModelChoice {
  provider: string
  model: string
}

export interface ChatModelConfig {
  list(): Promise<Array<ChatModelChoice & { name: string; reasoning?: { efforts: string[]; default?: string } | null }>>
  get(target: Target, selfId: string): ChatModelChoice | null
  set(target: Target, selfId: string, choice: ChatModelChoice | null): void
  setEffort(target: Target, selfId: string, choice: ChatModelChoice, effort: string): void
}

export interface LlmFacade {
  readonly generateImage: GenerateImage
  readonly generateVideo: GenerateVideo
  readonly config: { readonly model: ChatModelConfig }
  generate(options: { text: string; system?: string; sessionId?: string; maxTokens?: number; temperature?: number; model?: ChatModelChoice }): Promise<string>
  /** 润色：保留原意，只修病句、补标点、顺语序。 */
  polish(text: string, options?: LlmTextOptions): Promise<string>
  /** 改写：按 `instruction` 换一种说法（正式 / 口语 / 简短……）。 */
  rewrite(text: string, options?: LlmTextOptions): Promise<string>
  /** 摘要：压到 `maxLength` 字以内，只留事实。 */
  summarize(text: string, options?: LlmSummaryOptions): Promise<string>
}

/** `ctx.tts`：文字转语音，返回可直接发送的音频地址或 data URL。 */
export interface TtsFacade {
  speak(text: string): Promise<string>
}

/** `ctx.think`：以她的人格跑一轮后台会话（不发到任何聊天），返回模型输出的正文。 */
export interface ThinkOptions {
  title?: string
  /** 同一插件里区分多个后台会话。 */
  key?: string
  timeoutMs?: number
  noTools?: boolean
  level?: string
}

export interface ChatLogRow {
  t: number
  target: Target
  who: string
  text: string
  userId?: string
  forgottenAt?: number
}

/** `ctx.chatLog`：她的聊天流水（只读当天 + 追加一条旁白）。 */
export interface ChatLogFacade {
  read(target: Target, day: string): Promise<ChatLogRow[]>
  append(target: Target, who: string, text: string, userId?: string): Promise<boolean>
}

/** `ctx.chat`：她所在聊天的运行态。房间键用 roomKey(target)；没有聊天中枢时 available 为 false。 */
export interface ChatFacade {
  readonly available: boolean
  readonly lastOwnerChatAt: number
  readonly lastBotToOwner: { at: number; text: string }
  lastPrivateAt(userId: string): number
  memoryResetAt(userId: string): number
  logChat(room: string, who: string, text: string, userId?: string, options?: { via?: string; at?: number }): Promise<boolean>
  deleteChatLog(day: string): Promise<void>
  forgetChatLog(userId: string, query?: string, room?: string): Promise<number | undefined>
  chatLogRevision(): number
  chatLogDays(): string[]
  chatLogOf(day: string, persona?: string): Array<{ t: number; chatId: string; who: string; text: string; uid?: string; mid?: string; selfId?: string; personaId?: string; forgottenAt?: number }>
  resetPersonChat(userId: string): any
  resetChat(room: string): unknown
  joinTopic(room: string): void
  leaveTopic(room: string): void
  stats(): { received?: number; sent?: number; [key: string]: unknown }
  chatCooldown(room: string): { retryAt: number; message?: string } | null
  systemSessionCooldown(key: string, options?: Record<string, unknown>): { retryAt: number; message?: string } | null
  runTurnInChat(room: string, prompt: string, options?: Record<string, unknown>): Promise<any>
  noteSaid(room: string, text: string): void
  sessions(): Record<string, { sessionId?: string; [key: string]: unknown }>
  chatOfSession(sessionId: string): string
  turnSenders(sessionId: string): string[]
  turnDirectFromOwner(sessionId: string): boolean
  speakersOf(sessionId: string): string[]
  personaOf(sessionId: string): string
  lastTextOf(sessionId: string): string
  modelFor(chat: unknown): string
  markSlowNotice(sessionId: string): void
  recentFiles(room: string): Array<{ id?: string; name: string; [key: string]: unknown }>
  recentMedia(room: string): any
  recentImages(room: string): any
  referenceImage(chat: unknown, ref: string): Promise<Buffer | null>
  stickerElement(room: string, index: number): Element | null
  filterHistory(room: string, rows: any[]): any[]
  deliver(room: string, text: string, options?: Record<string, unknown>): Promise<any>
  sendText(room: string, text: string, ...rest: any[]): Promise<any>
  sendSegments(room: string, elements: Element[], ...rest: any[]): Promise<any>
  sendImage(room: string, file: string, ...rest: any[]): Promise<any>
  sendFile(room: string, file: string, name?: string): Promise<any>
  sendSticker(room: string, name: string): Promise<boolean>
  checkSendableFile(config: Record<string, any>, file: string): { src: string; external: boolean; size: number; maxBytes: number }
  runSystemTurn(key: string, title: string, prompt: string, options?: Record<string, unknown>): Promise<string>
  remountAll(): void
  transcribe(element: Element): Promise<string>
  owner(): string
  readonly modules: { dir(): string; status(): Array<{ id: string; running?: boolean; [key: string]: unknown }> }
  connections(): Array<{ platform: string; [key: string]: unknown }>
  canReadMedia(bot: BotLike, draft: unknown): boolean
  muted(room: string): boolean
  mutedUntil(room: string): number | undefined
  readonly persona: {
    current(): string
    look(sessionId?: string): { image: Buffer | null; references: unknown[]; appearance: string }
  }
}

/** HTTP 插件提供的出站请求，以及兼容旧面板的入站请求辅助方法。 */
export type HttpHelpers = import('./runtime-api.ts').PluginHttp & {
  request: import('./http.ts').PluginHttp
  fetch(url: string | URL, init?: RequestInit): Promise<Response>
  body(req: any): Promise<Record<string, any>>
  raw(req: any, maxBytes: number): Promise<Buffer>
  query(req: any): Record<string, string>
  send(res: any, status: number, body: unknown, type?: string): void
}

/** 插件写入系统提醒（reminder）的条目：支持静态文本或按会话动态生成的函数。 */
export type ReminderEntry = string | ((args: any) => string | string[] | null | undefined)

/** `ctx.reminder`：向系统提醒写入规则（持久规则或当前轮次一次性提醒）。 */
export interface ReminderFacade {
  /** 注册系统提醒规则（静态文本或动态函数），随插件卸载自动清理。 */
  add(entry: ReminderEntry): () => void
  /** `add` 的别名。 */
  push(entry: ReminderEntry): () => void
  /** 向指定会话的当前/下一轮注入一次性系统提醒（不污染用户消息正文）。 */
  turn(chatId: string, text: string): () => void
}

/** `ctx.text`：模型输出进平台前的清洗。 */
export interface TextHelpers {
  /** 去掉内部标签、提示词回声、Markdown；返回可以直接发出去的纯文本。 */
  clean(value: unknown, label?: string): string
  /** 模型选择了沉默（[沉默] 或只有标点）。 */
  isSilence(value: unknown): boolean
  /** 平台已确认本次投递。 */
  sent(receipt: unknown): boolean
}

/** 管线本体（`ctx.middleware` 要挂到它上面）。 */
export interface PipelineLike {
  execute?(session: PipelineSession, text: string): Promise<import('./pipeline.ts').PipelineResult>
  use(fn: Middleware, options?: MiddlewareOptions): () => void
  command(name: string, handler: (...args: any[]) => unknown, options?: CommandOptions): () => void
  list?(session?: PipelineSession): CommandInfo[]
}

/**
 * 按平台 / 会话类型收窄的上下文。
 *
 * 作用域示例：`ctx.platform('qq').middleware(...)`、`ctx.guild().on(...)`。
 * 返回的是**同一份 ctx 的视图**，注册的东西仍然挂在当前模块上，模块卸载时一起撤。
 */
export interface ScopeFactory {
  filter(session: SessionLike): boolean
  any(): this
  never(): this
  user(...values: string[]): this
  self(...values: string[]): this
  channel(...values: string[]): this
  platform(...values: string[]): this
  guild(...values: string[]): this
  private(...values: string[]): this
  union(filter: ((session: SessionLike) => boolean) | this): this
  intersect(filter: ((session: SessionLike) => boolean) | this): this
  exclude(filter: ((session: SessionLike) => boolean) | this): this
}

export interface PluginContextExtras {
  hostContext?: import('../../core/module/context/runtime.ts').Context
  dispatch?: (mode: 'emit' | 'parallel' | 'serial' | 'bail' | 'waterfall' | 'chain', caller: unknown, event: string, args: unknown[]) => unknown
  bots?: BotsAccessor
  bot?: BotLike
  /** 读当前全局配置（每次读都拿最新的，不是加载时的快照）。 */
  rootConfig?: () => Record<string, any>
  Schema?: unknown
  h?: ElementFactory
  pipeline?: PipelineLike
  llm?: Omit<LlmFacade, 'generateImage' | 'generateVideo'>
  tts?: TtsFacade
  startAdapter?: (spec: AdapterSpec, config: unknown, signal?: AbortSignal) => Promise<AdapterHandle>
  /** 注册面板页面（内核把页面表交给前端侧栏）。 */
  registerPage?: (page: PluginPage, onRemove?: () => void) => () => void
  /** 记忆模块的本地预览入口（内核注入，只有 memory 用）。 */
  nativePreview?: (read: any) => () => void
  /** 内核服务表（voice / sing / database / ffmpeg…）。 */
  services?: { onChange?(fn: (name: string, present: boolean) => void): () => void; provide(name: string, impl: any, provider: string): () => void; get<T = any>(name: string): T | null; has(name: string): boolean; require<T = any>(name: string): T; names(): string[] }
}

export interface PluginPage {
  followConsoleNetwork?: boolean
  /** 面板路由路径，例如 /sandbox 或 /adapters/qq。 */
  path: string
  /** 侧栏显示的名字。 */
  name: string
  /** 图标（emoji 或内置图标名）。 */
  icon?: string
  /** 排序权重，小的在前。 */
  order?: number
  /** 页面分类元数据。控制台在独立页面栏展示已注册的路由。 */
  group?: 'home' | 'self' | 'express' | 'platform' | 'system' | 'market'
  /** 页面地址。给绝对地址（http://…）时直接用它，否则按插件路由前缀拼。 */
  url?: string
}

/** 每次调用返回一个尚未监听的 HTTP Server，框架负责分配端口和释放连接。 */
export interface HostedPluginPage extends Omit<PluginPage, 'url' | 'followConsoleNetwork'> {
  createServer: () => import('node:http').Server
  /** HTTP 服务内的入口路径，默认 /。 */
  entry?: string
  /** 兼容旧插件，托管页面现在统一绑定本机回环地址。 */
  localOnly?: boolean
  url?: never
}

/**
 * 插件上下文：只有 `apply(ctx, config)` 这一种写法。
 *
 * `ctx.config` 是本插件自己的配置（面板按 config.ts 的 Schema 渲染）；
 * `ctx.root.config` 是全局配置。两者都是活对象，改配置后读到的就是最新值。
 */
export interface FfmpegService {
  path(): string
  run(args: string[], options?: { timeoutMs?: number; signal?: AbortSignal; cwd?: string }): Promise<{stdout: Uint8Array; stderr: Uint8Array}>
}

export interface PluginContext extends ScopeFactory {
  readonly background: { think(prompt: string, options?: ThinkOptions): Promise<string>; cooldown(key?: string): { retryAt: number; message?: string } | null }
  readonly scope: Omit<import('./runtime-api.ts').RuntimeServices['scope'], 'run' | 'isActive'> & {
    readonly isActive: boolean
    run<T>(work: (signal: AbortSignal) => T | PromiseLike<T>, cancellation?: AbortSignal): Promise<T>
  }
  /** @deprecated Framework APIs inherit the instance lifetime. Use scope.run for native I/O. */
  readonly signal: AbortSignal
  tools: { define(tool: { name: string; execute: Function }): () => void }
  readonly puppeteer: {
    executablePath(): string
    launch(options?: import('puppeteer-core').LaunchOptions): Promise<import('puppeteer-core').Browser>
    touch(page: import('puppeteer-core').Page): void
  } | null
  readonly database: import('minato').Database | undefined
  readonly model: import('minato').Database
  readonly python: {
    ensureUv(options?: { executable?: string; signal?: AbortSignal }): Promise<string>
    detect(options?: { executable?: string; modules?: string[]; force?: boolean }): { path: string; version: string; modules: Record<string, boolean> } | null
    prepare(directory: string, options?: { version?: string; uv?: string; env?: Record<string, string>; signal?: AbortSignal }): Promise<string>
  } | null
  readonly ffmpeg: FfmpegService | null
  readonly silk: import('./silk.ts').SilkService | null
  readonly instanceId: string
  readonly id: string
  readonly version: string
  readonly apiVersion: number
  /** 实例工作目录，data 子目录与 dataDir() 相同。 */
  /** 注册控制台配色。ID 以 ext- 开头，插件停用时自动移除。 */
  theme(id: string, theme: { name: string; mode: 'light' | 'dark'; colors: string; dots: string; styles?: Partial<Record<'sidebar' | 'sidebarHeader' | 'breadcrumb' | 'card' | 'activeEntry' | 'headerDecoration' | 'breadcrumbDecoration', Record<string, string>>> }): () => void
  readonly baseDir: string
  readonly pluginDir: string
  /** 本插件的配置对象（活值）。 */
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
  /** 全局配置。 */
  readonly app: this['root']
  readonly options: Record<string, any>
  readonly root: PluginContext & { update(patch: any): unknown }
  /** 保存本插件的配置。 */
  updateConfig(patch: Record<string, any> | ((current: Record<string, any>) => Record<string, any>), scope?: 'plugin' | 'root'): Record<string, any>
  /** 定时器随模块卸载自动回收（Cordis 的 effect 语义），不要用裸 setInterval。 */
  setInterval: (fn: () => unknown, ms: number, label?: string) => () => void
  setTimeout: (fn: () => unknown, ms: number) => () => void
  readonly schema: import('./runtime-api.ts').RuntimeServices['schema']
  readonly permissions: import('./runtime-api.ts').RuntimeServices['permissions']
  sleep(delay: number): Promise<void>
  throttle<A extends unknown[]>(callback: (...args: A) => unknown, delay: number, noTrailing?: boolean): ((...args: A) => void) & { dispose(): void }
  debounce<A extends unknown[]>(callback: (...args: A) => unknown, delay: number): ((...args: A) => void) & { dispose(): void }
  effect<T extends { dispose(): unknown } | (() => unknown)>(setup: (ctx: this, config?: any) => T, config?: any): T
  /** 入站中间件，默认挂在 `middleware` 段。 */
  middleware: (fn: Middleware, options?: boolean | MiddlewareOptions) => () => void
  /** 注册本地指令：不经过 AI，用户发「/名字 参数」直接命中。 */
  command: {
    (signature: string, config: import('./runtime-api.ts').RuntimeCommandConfig): CommandBuilder
    (signature: string, description?: string, config?: import('./runtime-api.ts').RuntimeCommandConfig): CommandBuilder
    (signature: string, handler: (...args: any[]) => unknown): () => void
  }
  /** 已注册的指令；给了会话就只列它有权用的。 */
  commands: (session?: SessionLike) => CommandInfo[]
  /** 注册给 AI 调用的工具：用户不能直接触发，得模型自己决定调用并传参。 */
  /** 动态工厂可声明所有可能返回的工具名，启用时即保留。 */
  tool: (builder: unknown, names?: readonly string[] | (() => readonly string[])) => () => void
  /** 构建工具定义（纯构造，不注册）；多个工具用 ctx.tool(工厂函数) 一起挂。 */
  defineTool: (spec: any) => any
  /** 给面板加 HTTP 接口（`/aurabot/api/ext/<id>/…`）。 */
  server: ServerFacade
  /** 在面板侧栏注册一个页面。 */
  page(page: HostedPluginPage): Promise<{ url: string; dispose: () => void }>
  page(page: PluginPage): () => void
  /** 日志：info / warn / debug / error；debug 只在调试模式输出。 */
  logger: ((name: string) => import('./runtime-api.ts').RuntimeLogger) & { info: (...args: any[]) => void; warn: (...args: any[]) => void; error: (...args: any[]) => void; debug: (...args: any[]) => void }
  /** DeepSeek Harness 的 ctx。 */
  harness: Record<string, any>
  /** 取另一个模块的导出对象；没在跑返回 null。 */
  get: <T = unknown>(id: string) => T | null
  /** 注册一项能力（服务），模块卸载自动摘掉；别的插件用 ctx.get(name) 取。 */
  provide: (name: string, impl: any) => () => void
  /** 取服务，没有就抛错（比 get 更适合必须可用的场合）。 */
  require: <T = unknown>(name: string) => T
  /** 服务表。 */
  services: { get<T = any>(name: string): T | null; has(name: string): boolean; require<T = any>(name: string): T; names(): string[] }
  /** 取另一个模块导出对象的懒代理（对方晚加载也能用）。 */
  lazy: <T = unknown>(id: string) => T
  /** 另一个模块是否在跑。 */
  has: (id: string) => boolean
  /** 这个 ID 是不是主人（支持多个主人 ID）。 */
  accessOf(session: SessionLike): 'owner' | 'blacklisted' | 'whitelisted' | 'ordinary'
  /** 向系统提醒写入插件规则或当前轮次提醒（优先使用）。 */
  reminder: ReminderFacade
  /** 每轮回复前追加一段上下文（`ctx.reminder.add` 兼容别名）。 */
  prompt: (fn: ReminderEntry) => () => void
  /** 追加到系统提示的规则行。 */
  rule: (fn: any) => () => void
  /** 出站治理面。 */
  proactive: { available: boolean; submit(input?: any): any; statusOf(id: any): any }
  /** 直接问一次模型（不进会话）。 */
  ask: (options: any) => Promise<any>
  /** 以人格跑一轮后台会话，返回正文；失败抛错。 */
  think(bot: BotLike, channel: string | Pick<Target, 'type' | 'id'>, prompt: string, options?: ThinkOptions): Promise<string>
  think(prompt: string, options?: ThinkOptions): Promise<string>
  /** 后台会话还在退避期就返回重试时间，否则 null。 */
  thinkCooldown(bot: BotLike, channel: string | Pick<Target, 'type' | 'id'>, key?: string): Promise<{ retryAt: number; message?: string } | null>
  thinkCooldown(key?: string): { retryAt: number; message?: string } | null
  chatLog: ChatLogFacade
  chat: ChatFacade
  http: HttpHelpers | undefined
  media: { download(url: string, maxBytes: number): Promise<Buffer>; inspect(bytes: Buffer): { width: number; height: number; mime: string } }
  /** 工具执行时：这一轮说话的人是不是全是主人。 */
  turnFromOwner: (sessionId: string) => boolean
  text: TextHelpers
  /** 适配器实例：连接 → 上线 → 可用；模块卸载时自动断开。 */
  adapter: (spec: AdapterSpec, config?: unknown) => Promise<AdapterHandle>
  /** 当前插件作用域内已注册的机器人。 */
  bots: BotsAccessor
  broadcast(channels: readonly string[], content: ElementSource, forced?: boolean): Promise<string[]>
  broadcast(content: ElementSource, forced?: boolean): Promise<string[]>
  broadcastTo(bot: BotLike, channels: readonly string[], content: ElementSource, options?: { timeoutMs?: number }): Promise<BroadcastResult[]>
  /** @deprecated 仅供已发布的插件兼容。 */
  broadcastTo(targets: Target[], content: ElementSource, options?: { timeoutMs?: number }): Promise<BroadcastResult[]>
  /** 往模块总线发一个自定义事件（别的模块 `ctx.on(名字)` 能收到）。 */
  emit(event: string, ...args: any[]): void
  emit(session: object, event: string, ...args: any[]): void
  /** 事件：`dispose` 走卸载队列，其它自定义事件照常。 */
  component(name: string, render: (attrs: Record<string, any>, children: import('../core/element.ts').Element[], session: SessionLike) => unknown, options?: { session?: boolean }): () => void
  match(pattern: string | RegExp, response: ElementSource | ((session: SessionLike, captures: [string, ...string[]]) => unknown), options?: import('./runtime-api.ts').RuntimeMatchOptions): () => void
  readonly registry: import('./runtime-api.ts').RuntimeServices['registry']
  readonly lifecycle: import('./runtime-api.ts').RuntimeServices['lifecycle']
  readonly timer: import('./runtime-api.ts').RuntimeServices['timer']
  readonly reflect: import('./runtime-api.ts').RuntimeServices['reflect']
  collect(label: string, dispose: () => void): () => void
  extend(meta?: object): this
  isolate(name: string, label?: symbol): this
  intercept(name: string, config: any): this
  set(name: string, service?: unknown): () => void
  inject(deps: Dependencies, apply: (ctx: this) => unknown): import('./runtime-api.ts').PluginFiber
  plugin<C = Record<string, any>>(plugin: (((ctx: this, config: C) => unknown) | (new (ctx: PluginContext, config: C) => object) | {
    name?: string; reusable?: boolean; inject?: Dependencies; apply: (ctx: PluginContext, config: C) => unknown
  }), config?: C): import('./runtime-api.ts').PluginFiber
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
  on: (event: string, fn: (...args: any[]) => unknown, options?: boolean | { prepend?: boolean }) => () => void
  /** 这个模块专属的数据目录（自动建好）：`data/plugins/@scope/name/`，多实例时按实例分开。 */
  dataDir: (...parts: string[]) => string
  /** 本插件实例的系统临时目录，可再生成的缓存放在这里。 */
  tempDir: (...parts: string[]) => string
  Schema?: unknown
  h?: ElementFactory
  readonly llm: LlmFacade
  tts?: TtsFacade
  [key: string]: any
}

type Dependencies = readonly string[] | Record<string, { required: boolean } | readonly string[]>
