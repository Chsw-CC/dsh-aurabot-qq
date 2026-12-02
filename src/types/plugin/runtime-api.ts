export interface RuntimeCommandConfig { authority?: number; permissions?: string[] }
export interface RuntimeMatchOptions { appel?: boolean; fuzzy?: boolean; i18n?: boolean }
export interface RuntimeShortcut extends RuntimeMatchOptions { args?: unknown[]; options?: Record<string, unknown> }
export interface RuntimeOption extends RuntimeCommandConfig { type?: string; fallback?: unknown; value?: unknown }
export type RuntimeLogger = Pick<Console, 'info' | 'warn' | 'error' | 'debug'>
export interface PluginFiber {
  readonly uid: number | null
  readonly state: number
  dispose(): Promise<void>
}
export interface RuntimeServices {
  timer: { setTimeout(fn: () => void, delay: number): () => void; setInterval(fn: () => void, delay: number): () => void }
  scope: PluginFiber
  lifecycle: { flush(): Promise<void> }
  registry: { readonly size: number; has(plugin: Function | object): boolean; delete(plugin: Function | object): unknown }
  reflect: { get(name: string, strict?: boolean): unknown; provide(name: string, value?: unknown): () => void }
  permissions: { test(names: string[], session: unknown): Promise<boolean> }
  i18n: { define(locale: string, tree: object): void; text(locales: string[], paths: string[], params?: object): string }
  schema: ReturnType<import('../../core/module/context/dynamic-schema.ts').DynamicSchemas['forPlugin']>
}
export type { PluginHttp } from './http.ts'
