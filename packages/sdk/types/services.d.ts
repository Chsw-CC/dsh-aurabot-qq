import type { Element, Target } from './platform.js'

export interface Logger {
  info(...args: any[]): void
  warn(...args: any[]): void
  error(...args: any[]): void
  /** 只在面板打开「调试模式」时输出。 */
  debug(...args: any[]): void
}

export interface PageOptions {
  /** 侧栏路由，例如 /weather。 */
  path: string
  name: string
  icon?: string
  order?: number
  /** 页面分类元数据。控制台在独立页面栏展示已注册的路由。 */
  group?: 'home' | 'self' | 'express' | 'platform' | 'system' | 'market'
  /** 全局监听设置变更时，由框架重载提供此页面的插件实例。 */
  followConsoleNetwork?: boolean
  /** 绝对地址（http://…）时直接内嵌它，否则按插件路由前缀拼。 */
  url?: string
}

/** 每次调用返回一个尚未监听的 HTTP Server，框架负责分配端口和释放连接。 */
export interface HostedPageOptions extends Omit<PageOptions, 'url' | 'followConsoleNetwork'> {
  createServer: () => import('node:http').Server
  /** HTTP 服务内的入口路径，默认 /。 */
  entry?: string
  /** 兼容旧插件，托管页面现在统一绑定本机回环地址。 */
  localOnly?: boolean
  url?: never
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
  polish(text: string, options?: { instruction?: string; maxTokens?: number; temperature?: number }): Promise<string>
  rewrite(text: string, options?: { instruction?: string; maxTokens?: number; temperature?: number }): Promise<string>
  summarize(text: string, options?: { maxLength?: number; instruction?: string; maxTokens?: number; temperature?: number }): Promise<string>
}

export interface TtsFacade {
  speak(text: string): Promise<string>
}

export interface ServerFacade {
  body(req: any): Promise<Record<string, any>>
  raw(req: any, maxBytes: number): Promise<Buffer>
  query(req: any): Record<string, string>
  send(res: any, status: number, body: unknown, type?: string): void
  get(path: string, handler: (req: any, res: any) => unknown, options?: { access?: 'panel' | null }): () => void
  post(path: string, handler: (req: any, res: any) => unknown, options?: { access?: 'panel' | null }): () => void
  put(path: string, handler: (req: any, res: any) => unknown, options?: { access?: 'panel' | null }): () => void
  patch(path: string, handler: (req: any, res: any) => unknown, options?: { access?: 'panel' | null }): () => void
  delete(path: string, handler: (req: any, res: any) => unknown, options?: { access?: 'panel' | null }): () => void
}

export interface Services {
  get<T = any>(name: string): T | null
  has(name: string): boolean
  require<T = any>(name: string): T
  names(): string[]
}

export interface BrowserPage {
  goto(url: string, options?: object): Promise<unknown>
  setContent(html: string, options?: object): Promise<void>
  evaluate<T>(fn: () => T): Promise<Awaited<T>>
  screenshot(options?: object): Promise<Uint8Array | string>
  title(): Promise<string>
  url(): string
  close(): Promise<void>
}

export interface ManagedBrowser {
  readonly connected: boolean
  newPage(): Promise<BrowserPage>
  pages(): Promise<BrowserPage[]>
  version(): Promise<string>
  close(): Promise<void>
}
