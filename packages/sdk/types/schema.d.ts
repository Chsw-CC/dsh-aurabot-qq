import type { ElementFactory } from './platform.js'

export interface SchemaField<T> {
  default(value: T): this
  title(value: string): this
  description(value: string): this
  min(value: number): this
  max(value: number): this
  role(value: string, options?: { rows?: [number, number] }): this
  required(value?: boolean): this
  visibleWhen(key: string): this
  hidden(value?: boolean): this
  deprecated(value?: boolean): this
  experimental(value?: boolean): this
  readonly kind: string
  defaults(): Record<string, unknown>
  validate(value: unknown): { ok: boolean; value?: T; error?: string }
}

export declare const h: ElementFactory
export declare const Schema: SchemaFactory

export interface SchemaFactory {
    string(): SchemaField<string>
    boolean(): SchemaField<boolean>
    number(): SchemaField<number>
    natural(): SchemaField<number>
    percent(): SchemaField<number>
    union<T>(values: readonly T[]): SchemaField<T>
    array<T>(item: SchemaField<T>): SchemaField<T[]>
    object<S extends Record<string, SchemaField<any>>>(shape: S): SchemaField<{ [K in keyof S]: S[K] extends SchemaField<infer T> ? T : never }>
}

declare global {
  const Schema: SchemaFactory
  /** 宿主注入的消息元素工厂，无需导入。 */
  const h: ElementFactory
}
