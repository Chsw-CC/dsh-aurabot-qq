import type { ElementFactory } from './platform.js'

export interface SchemaField<T> {
  /** 设置未填写时使用的值，与 required() 互斥。 */
  default(value: T): this
  title(value: string): this
  description(value: string): this
  min(value: number): this
  max(value: number): this
  role(value: string, options?: { rows?: [number, number] }): this
  collapse(value?: boolean): this
  disabled(value?: boolean): this
  step(value: number): this
  integer(): this
  pattern(value: RegExp): this
  /** 要求调用方提供值，与 default() 互斥。插件配置缺少必填值时，内核中止该实例的启动。 */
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
  dynamic<T extends string | number | boolean = string>(name: string, options?: {
    refresh?: string; dependencies?: string[]; allowCustom?: boolean
  }): SchemaField<T>
  string(): SchemaField<string>
  boolean(): SchemaField<boolean>
  number(): SchemaField<number>
  natural(): SchemaField<number>
  percent(): SchemaField<number>
  const<T = undefined>(value?: T): SchemaField<T>
  date(): SchemaField<Date>
  bitset(flags: Record<string, number>): SchemaField<number>
  path(options?: { filters?: string[]; allowCreate?: boolean }): SchemaField<string>
  union<const S extends readonly unknown[]>(values: S): SchemaField<Output<S[number]>>
  tuple<const S extends readonly Input[]>(items: S): SchemaField<{ [K in keyof S]: Output<S[K]> }>
  dict<S extends Input>(item: S): SchemaField<Record<string, Output<S>>>
  intersect<S extends Input>(items: readonly S[]): SchemaField<Record<string, unknown>>
  transform<S extends Input, T>(item: S, convert: (value: Output<S>) => T): SchemaField<T>
  computed<S extends Input>(item: S): SchemaField<Output<S> | SwitchValue<Output<S>>>
  resolve<T>(value: T | SwitchValue<T>, session: object): T
  array<S extends Input>(item: S): SchemaField<Output<S>[]>
  object<S extends Record<string, Input>>(shape: S): SchemaField<{ [K in keyof S]: Output<S[K]> }>
}

type Input = SchemaField<any> | StringConstructor | NumberConstructor | BooleanConstructor
type Output<S> =
  S extends SchemaField<infer T>
    ? T
    : S extends StringConstructor
      ? string
      : S extends NumberConstructor
        ? number
        : S extends BooleanConstructor
          ? boolean
          : S
interface SwitchValue<T> {
  $switch: { branches: Array<{ case: { $eq: [{ $: string }, string | number | boolean] }; then: T }>; default: T }
}

declare global {
  const Schema: SchemaFactory
  /** 宿主注入的消息元素工厂，无需导入。 */
  const h: ElementFactory
}
