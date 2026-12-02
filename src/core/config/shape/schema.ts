// 模块配置的 Schema：写一份声明，面板表单、默认值、校验都从它派生。
// 只依赖自身，不引第三方（插件要在任意 DSH 环境里跑）。
//
//   export const config = Schema.object({
//     enabled: Schema.boolean().default(true).description('总开关'),
//     source: Schema.union(['both', 'local', 'remote']).default('both'),
//     maxMinutes: Schema.natural().min(4).max(30).default(10),
//   })

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'select'
  | 'password'
  | 'object'
  | 'array'
  | 'date'
  | 'path'
  | 'dict'
  | 'tuple'
  | 'bitset'
  | 'variant'
  | 'constant'

export interface DynamicOptions {
  refresh?: string
  dependencies?: string[]
  allowCustom?: boolean
}

export interface SettingsField {
  dynamic?: DynamicOptions & { source: string }
  key: string
  label?: string
  type: FieldType
  role?: string
  collapsed?: boolean
  disabled?: boolean
  path?: PathOptions
  branches?: SettingsField[]
  when?: Record<string, unknown>
  section?: string
  literal?: unknown
  flags?: Record<string, number>
  rows?: [number, number]
  default?: unknown
  hint?: string
  min?: number
  max?: number
  step?: number
  options?: Array<{ value: string | number | boolean; label: string }>
  fields?: SettingsField[]
  item?: SettingsField
  required?: boolean
  visibleWhen?: string
  hidden?: boolean
  deprecated?: boolean
  experimental?: boolean
}

export interface ValidateResult<T> {
  ok: boolean
  value?: T
  error?: string
}

interface SwitchValue<T> {
  $switch: { branches: Array<{ case: { $eq: [{ $: string }, string | number | boolean] }; then: T }>; default: T }
}

export interface PathOptions {
  filters?: string[]
  allowCreate?: boolean
}
type Input = SchemaNode<any> | StringConstructor | NumberConstructor | BooleanConstructor
type Output<S> =
  S extends SchemaNode<infer T>
    ? T
    : S extends StringConstructor
      ? string
      : S extends NumberConstructor
        ? number
        : S extends BooleanConstructor
          ? boolean
          : S
type Kind =
  | 'date'
  | 'path'
  | 'tuple'
  | 'dict'
  | 'bitset'
  | 'dynamic'
  | 'constant'
  | 'intersect'
  | 'transform'
  | 'boolean'
  | 'string'
  | 'number'
  | 'union'
  | 'array'
  | 'object'

export class SchemaNode<T = unknown> {
  readonly kind: Kind
  private fallback: T | undefined
  private hasDefault = false
  private desc = ''
  private label = ''
  private multiline = false
  private fieldRole?: SettingsField['role']
  private rows?: [number, number]
  private visibilityKey?: string
  private isHidden = false
  private isDeprecated = false
  private isExperimental = false
  private isRequired = false
  private isSecret = false
  private lower: number | undefined
  private upper: number | undefined
  private intOnly = false
  private members: unknown[] = []
  private item: SchemaNode | undefined
  private shape: Record<string, SchemaNode> | undefined

  private dynamicOptions?: SettingsField['dynamic']
  source(name: string, options: DynamicOptions): this {
    this.dynamicOptions = { ...options, source: name }
    return this
  }

  private folded = false
  collapse(value = true): this {
    this.folded = value
    return this
  }
  private locked = false
  private increment?: number
  private regex?: RegExp
  private branches: SchemaNode[] = []
  private pathOptions?: PathOptions
  private flags?: Record<string, number>
  private mapper?: (value: any) => unknown

  disabled(value = true): this {
    this.locked = value
    return this
  }
  step(value: number): this {
    this.increment = value
    return this
  }
  pattern(value: RegExp): this {
    this.regex = value
    return this
  }
  alternatives(nodes: SchemaNode[]): this {
    this.branches = nodes
    return this
  }
  paths(options: PathOptions): this {
    this.pathOptions = options
    return this
  }
  bits(flags: Record<string, number>): this {
    this.flags = Object.fromEntries(Object.entries(flags).filter(([, n]) => typeof n === 'number'))
    return this
  }
  map(fn: (value: any) => unknown): this {
    this.mapper = fn
    return this
  }

  constructor(kind: Kind) {
    this.kind = kind
  }

  default(value: NoInfer<T>): this {
    if (this.isRequired) throw new TypeError('.required() 与 .default() 不能同时使用')
    this.fallback = value as T
    this.hasDefault = true
    return this
  }

  title(label: string): this {
    this.label = label
    return this
  }

  description(text: string): this {
    this.desc = text
    return this
  }

  visibleWhen(key: string): this {
    this.visibilityKey = key
    return this
  }

  hidden(value = true): this {
    this.isHidden = value
    return this
  }

  deprecated(value = true): this {
    this.isDeprecated = value
    return this
  }

  experimental(value = true): this {
    this.isExperimental = value
    return this
  }

  required(value = true): this {
    if (value && this.hasDefault) throw new TypeError('.required() 与 .default() 不能同时使用')
    this.isRequired = value
    return this
  }

  role(name: string, options?: { rows?: [number, number] }): this {
    this.fieldRole = name || undefined
    if (name === 'textarea' && options?.rows) {
      const [min, max] = options.rows
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min)
        throw Error('textarea 的行数范围无效')
      this.rows = [min, max]
    }
    if (name === 'secret') this.isSecret = true
    if (name === 'textarea' && this.kind === 'string') this.multiline = true
    return this
  }

  min(value: number): this {
    this.lower = value
    return this
  }

  max(value: number): this {
    this.upper = value
    return this
  }

  integer(): this {
    this.intOnly = true
    return this
  }

  /** union：成员是字面量，或 { value, label } */
  of(...values: unknown[]): this {
    this.members = values
    return this
  }

  /** array：元素 schema */
  items(node: SchemaNode): this {
    this.item = node
    return this
  }

  /** object：字段表 */
  fields(shape: Record<string, SchemaNode>): this {
    this.shape = shape
    return this
  }

  get defaultValue(): unknown {
    if (this.isRequired) return undefined
    if (this.hasDefault) return structuredClone(this.fallback)
    if (this.kind === 'constant') return this.members[0]
    if (this.kind === 'tuple') return this.branches.map((node) => node.defaultValue)
    if (this.kind === 'intersect') return this.defaults()
    if (this.kind === 'dict') return {}
    if (this.kind === 'bitset') return 0
    if (this.kind === 'path') return ''
    if (this.kind === 'union' && this.branches.length) return this.branches[0].defaultValue
    if (this.kind === 'boolean') return false
    if (this.kind === 'number') return this.lower ?? 0
    if (this.kind === 'string') return ''
    if (this.kind === 'union') return this.memberValues()[0]
    if (this.kind === 'array') return []
    if (this.kind === 'object') return this.defaults()
    return undefined
  }

  memberValues(): unknown[] {
    return this.members.map((m) => (isPlainObject(m) && 'value' in m ? (m as { value: unknown }).value : m))
  }

  /** object 形态的全部默认值 */
  defaults(): Record<string, unknown> {
    if (this.kind === 'intersect') {
      const values = Object.assign(
        {},
        ...this.branches.filter((n) => n.kind === 'object').map((n) => n.defaults()),
      )
      return Object.assign(
        values,
        ...this.branches.filter((n) => n.kind === 'union').map((n) => n.validate(values).value),
      )
    }
    if (this.kind !== 'object' || !this.shape) return {}
    const out: Record<string, unknown> = {}
    for (const [key, node] of Object.entries(this.shape)) {
      const value = node.defaultValue
      if (value !== undefined) out[key] = value
    }
    return out
  }

  validate(
    input: unknown,
    checkPath?: (path: string, options: PathOptions) => void,
    mode: 'complete' | 'draft' = 'complete',
  ): ValidateResult<T> {
    const missing = input === undefined || input === null
    if (this.isRequired && (missing || (typeof input === 'string' && !input.trim()))) {
      return mode === 'draft' ? { ok: true, value: input as T } : { ok: false, error: '必填项为空' }
    }
    if (missing) return { ok: true, value: this.defaultValue as T }
    switch (this.kind) {
      case 'dynamic':
        return ['string', 'number', 'boolean'].includes(typeof input)
          ? { ok: true, value: input as T }
          : { ok: false, error: '请选择单个候选值' }
      case 'constant':
        return input === this.members[0] ? { ok: true, value: input as T } : { ok: false, error: '值不匹配' }
      case 'date': {
        if (input === '' && !this.isRequired) return { ok: true, value: undefined }
        const date = new Date(input as string)
        return Number.isFinite(date.getTime()) ? { ok: true, value: date as T } : { ok: false, error: '日期无效' }
      }
      case 'path': {
        const filters = this.pathOptions?.filters
        const pickerRoot = input === 'data/files' && filters?.includes('directory')
        if (typeof input !== 'string' || (input && !pickerRoot && !validPickerPath(input)))
          return { ok: false, error: '请选择插件目录中的路径' }
        if (
          input &&
          filters?.length &&
          !filters.includes('directory') &&
          !filters.includes('file') &&
          !filters.some((ext) => input.toLowerCase().endsWith(ext.toLowerCase()))
        )
          return { ok: false, error: '不支持此文件类型' }
        if (input && checkPath) {
          try {
            checkPath(input, this.pathOptions || {})
          } catch (error) {
            return { ok: false, error: error.message }
          }
        }
        return { ok: true, value: input as T }
      }
      case 'bitset': {
        const flags = this.flags || {}
        const mask = Object.values(flags).reduce((a, b) => a | b, 0)
        const n =
          Array.isArray(input) && input.every((k) => typeof k === 'string' && Object.hasOwn(flags, k))
            ? input.reduce((a, k) => a | flags[k], 0)
            : input
        return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && (n & mask) === n
          ? { ok: true, value: n as T }
          : { ok: false, error: '位集选项无效' }
      }
      case 'transform': {
        const result = this.item!.validate(input, checkPath)
        if (!result.ok) {
          // A transform requires complete inputs. Keep a valid partial input editable.
          if (mode === 'complete') return { ok: false, error: result.error }
          return this.item!.validate(input, checkPath, mode) as ValidateResult<T>
        }
        try {
          return { ok: true, value: this.mapper!(result.value) as T }
        } catch (error) {
          return { ok: false, error: String(error) }
        }
      }
      case 'intersect': {
        if (!isPlainObject(input)) return { ok: false, error: '要对象' }
        const value = {}
        for (const node of this.branches) {
          const r = node.validate({ ...input, ...value }, checkPath, mode)
          if (!r.ok) return { ok: false, error: r.error }
          Object.assign(value, r.value)
        }
        return { ok: true, value: value as T }
      }
      case 'dict':
      case 'tuple': {
        const tuple = this.kind === 'tuple'
        if (tuple ? !Array.isArray(input) || input.length !== this.branches.length : !isPlainObject(input))
          return { ok: false, error: tuple ? '元组长度不符' : '要字典' }
        const entries = []
        for (const [key, value] of Object.entries(input)) {
          if (['__proto__', 'constructor', 'prototype'].includes(key)) return { ok: false, error: '无效字典键' }
          const r = (tuple ? this.branches[Number(key)] : this.item!).validate(value, checkPath, mode)
          if (!r.ok) return { ok: false, error: key + '：' + r.error }
          entries.push([key, r.value])
        }
        return { ok: true, value: (tuple ? entries.map((e) => e[1]) : Object.fromEntries(entries)) as T }
      }
      case 'boolean':
        if (typeof input === 'boolean') return { ok: true, value: input as T }
        if (input === 'true' || input === 1) return { ok: true, value: true as T }
        if (input === 'false' || input === 0) return { ok: true, value: false as T }
        return { ok: false, error: '要 true / false' }
      case 'string':
        if (typeof input === 'string' && this.regex && !new RegExp(this.regex).test(input))
          return { ok: false, error: '格式不匹配' }
        if (typeof input === 'string') return { ok: true, value: input as T }
        if (typeof input === 'number' && !this.regex && !this.isRequired)
          return { ok: true, value: String(input) as T }
        return { ok: false, error: '要文本' }
      case 'number': {
        const n = typeof input === 'number' ? input : Number(input)
        if (!Number.isFinite(n)) return { ok: false, error: '要数字' }
        if (this.intOnly && !Number.isInteger(n)) return { ok: false, error: '要整数' }
        if (this.lower !== undefined && n < this.lower) return { ok: false, error: `不能小于 ${this.lower}` }
        if (this.upper !== undefined && n > this.upper) return { ok: false, error: `不能大于 ${this.upper}` }
        return { ok: true, value: n as T }
      }
      case 'union': {
        if (this.branches.length) {
          // Prefer an already complete branch over one that only accepts a draft.
          if (mode === 'draft') {
            const complete = this.validate(input, checkPath)
            if (complete.ok) return complete
          }
          const exact = this.branches.filter(
            (n) =>
              n.kind === typeof input ||
              (n.kind === 'constant' && n.members[0] === input) ||
              (n.kind === 'array' && Array.isArray(input)),
          )
          for (const node of [...exact, ...this.branches.filter((n) => !exact.includes(n))]) {
            const r = node.validate(input, checkPath, mode)
            if (r.ok) return r as ValidateResult<T>
          }
          return { ok: false, error: '不符合任何可选类型' }
        }
        const values = this.memberValues()
        if (values.includes(input)) return { ok: true, value: input as T }
        return { ok: false, error: `只能是 ${values.join(' / ')}` }
      }
      case 'array': {
        if (!Array.isArray(input)) return { ok: false, error: '要数组' }
        if (!this.item) return { ok: true, value: input as T }
        const out: unknown[] = []
        for (const [i, v] of input.entries()) {
          const r = this.item.validate(v, checkPath, mode)
          if (!r.ok) return { ok: false, error: `第 ${i + 1} 项：${r.error}` }
          out.push(r.value)
        }
        return { ok: true, value: out as T }
      }
      case 'object': {
        if (!isPlainObject(input)) return { ok: false, error: '要对象' }
        if (!this.shape) return { ok: true, value: input as T }
        const out: Record<string, unknown> = {}
        for (const [key, node] of Object.entries(this.shape)) {
          const r = node.validate((input as Record<string, unknown>)[key], checkPath, mode)
          if (!r.ok) return { ok: false, error: `${key}：${r.error}` }
          out[key] = r.value
        }
        return { ok: true, value: out as T }
      }
      default:
        return { ok: true, value: input as T }
    }
  }

  toJSONSchema(): Record<string, any> {
    const schema: Record<string, any> = {}
    if (this.kind === 'constant') schema.const = this.members[0]
    else if (this.kind === 'union' && this.branches.length)
      schema.anyOf = this.branches.map((n) => n.toJSONSchema())
    else if (this.kind === 'intersect') schema.allOf = this.branches.map((n) => n.toJSONSchema())
    else if (this.kind === 'tuple')
      Object.assign(schema, {
        type: 'array',
        prefixItems: this.branches.map((n) => n.toJSONSchema()),
        minItems: this.branches.length,
        maxItems: this.branches.length,
      })
    else if (this.kind === 'dict')
      Object.assign(schema, { type: 'object', additionalProperties: this.item!.toJSONSchema() })
    else if (this.kind === 'bitset') schema.type = 'integer'
    else if (this.kind === 'path') schema.type = 'string'
    else if (this.kind === 'date') Object.assign(schema, { type: 'string', format: 'date-time' })
    else if (this.kind === 'transform') Object.assign(schema, this.item!.toJSONSchema())
    else if (this.kind === 'dynamic') schema.type = ['string', 'number', 'boolean']
    else if (this.kind === 'union') schema.enum = this.memberValues()
    else schema.type = this.intOnly ? 'integer' : this.kind
    if (this.kind === 'object') {
      const fields = Object.entries(this.shape || {})
      schema.properties = Object.fromEntries(fields.map(([name, node]) => [name, node.toJSONSchema()]))
      schema.required = fields.filter(([, node]) => node.isRequired && !node.hasDefault).map(([name]) => name)
      schema.additionalProperties = false
    }
    if (this.kind === 'array' && this.item) schema.items = this.item.toJSONSchema()
    if (this.desc) schema.description = this.desc
    if (this.hasDefault) schema.default = this.fallback
    if (this.lower !== undefined) schema.minimum = this.lower
    if (this.upper !== undefined) schema.maximum = this.upper
    return schema
  }

  /** 面板表单：object 展开成字段数组 */
  toSettings(prefix = ''): SettingsField[] {
    if (this.kind === 'intersect')
      return this.branches.flatMap((node) => {
        if (node.kind !== 'union')
          return node.toSettings(prefix).map((field) => ({ ...field, section: node.desc || undefined }))
        return node.branches.flatMap((branch) => {
          const fields = branch.toSettings(prefix)
          const when = Object.fromEntries(
            fields.filter((f) => f.type === 'constant').map((f) => [f.key, f.literal]),
          )
          return fields
            .filter((f) => f.type !== 'constant')
            .map((f) => ({ ...f, when, section: branch.desc || undefined }))
        })
      })
    if (this.kind !== 'object' || !this.shape) return []
    const fields: SettingsField[] = []
    for (const [key, node] of Object.entries(this.shape)) {
      fields.push(node.toField(prefix ? `${prefix}.${key}` : key))
    }
    return fields
  }

  toField(key: string): SettingsField {
    const field: SettingsField = {
      key,
      label: this.label || this.desc || key,
      type: this.fieldType(),
    }
    if (this.hasDefault && !this.containsSecret()) field.default = this.fallback
    if (this.dynamicOptions) field.dynamic = this.dynamicOptions
    if (this.folded) field.collapsed = true
    if (this.locked) field.disabled = true
    if (this.kind === 'constant') field.literal = this.members[0]
    if (this.pathOptions) field.path = this.pathOptions
    if (this.flags) field.flags = this.flags
    if (this.branches.length && this.kind !== 'intersect')
      field.branches = this.branches.filter((n) => n.kind !== 'transform' && !n.isHidden).map((n) => n.toField(''))
    if (this.kind === 'object' || this.kind === 'intersect') field.fields = this.toSettings()
    if (this.fieldRole) field.role = this.fieldRole
    if (this.rows) field.rows = [...this.rows]
    if (this.item) field.item = this.item.toField('')
    if (this.intOnly) field.step = 1
    if (this.increment !== undefined) field.step = this.increment
    if (this.desc) field.hint = this.desc
    if (this.upper !== undefined) field.max = this.upper
    if (this.lower !== undefined) field.min = this.lower
    if (this.kind === 'union' && !this.branches.length) {
      field.options = this.members.map((m) => {
        if (isPlainObject(m) && 'value' in m) {
          const item = m as { value: string; label?: string }
          return { value: item.value, label: item.label ?? String(item.value) }
        }
        return { value: m as string | number | boolean, label: String(m) }
      })
    }
    if (this.kind === 'union' && field.type === 'select' && this.branches.length) {
      field.options = this.branches
        .filter((n) => !n.isHidden)
        .map((n) => ({
          value: n.members[0] as string,
          label: n.label || n.desc || String(n.members[0]),
          disabled: n.locked,
        }))
      delete field.branches
    }
    if (this.isRequired) field.required = true
    if (this.visibilityKey) field.visibleWhen = this.visibilityKey
    if (this.isHidden) field.hidden = true
    if (this.isDeprecated) field.deprecated = true
    if (this.isExperimental) field.experimental = true
    return field
  }

  private containsSecret(): boolean {
    return (
      this.isSecret ||
      this.branches.some((node) => node.containsSecret()) ||
      Boolean(this.item?.containsSecret()) ||
      Object.values(this.shape || {}).some((node) => node.containsSecret())
    )
  }

  private fieldType(): FieldType {
    if (this.containsSecret()) return 'password'
    if (this.kind === 'intersect') return 'object'
    if (this.kind === 'union' && this.branches.length)
      return this.branches.every((n) => n.kind === 'constant') ? 'select' : 'variant'
    if (
      this.kind === 'date' ||
      this.kind === 'path' ||
      this.kind === 'dict' ||
      this.kind === 'tuple' ||
      this.kind === 'bitset' ||
      this.kind === 'constant'
    )
      return this.kind
    if (this.kind === 'object' || this.kind === 'array') return this.kind
    if (this.kind === 'boolean') return 'boolean'
    if (this.kind === 'number') return 'number'
    if (this.kind === 'union' || this.kind === 'dynamic') return 'select'
    if (this.multiline) return 'textarea'
    return 'text'
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export const Schema = {
  dynamic: <T extends string | number | boolean = string>(name: string, options: DynamicOptions = {}) =>
    new SchemaNode<T>('dynamic').source(name, options),
  boolean: () => new SchemaNode<boolean>('boolean'),
  string: () => new SchemaNode<string>('string'),
  number: () => new SchemaNode<number>('number'),
  natural: () => new SchemaNode<number>('number').min(0).integer(),
  percent: () => new SchemaNode<number>('number').min(0).max(1),
  date: () => new SchemaNode<Date>('date'),
  path: (options: PathOptions = {}) => new SchemaNode<string>('path').paths(options),
  const: <T = undefined>(value?: T) => new SchemaNode<T>('constant').of(value),
  bitset: (flags: Record<string, number>) => new SchemaNode<number>('bitset').bits(flags),
  computed: <S extends Input>(item: S) => {
    const condition = Schema.object({
      $eq: Schema.tuple([Schema.object({ $: String }), Schema.union([Number, Boolean, String])]),
    })
    const rule = Schema.object({
      $switch: Schema.object({
        branches: Schema.array(Schema.object({ case: condition.required(), then: from(item) })),
        default: from(item),
      }).required(),
    }).title('按会话条件取值')
    return new SchemaNode('union').alternatives([from(item), rule])
  },
  resolve<T>(value: T | SwitchValue<T>, session: object): T {
    if (!isPlainObject(value) || !Object.hasOwn(value, '$switch')) return value as T
    const config = (value as unknown as SwitchValue<T>).$switch
    for (const branch of config.branches) {
      const [field, expected] = branch.case.$eq
      if (Object.hasOwn(session, field.$) && session[field.$] === expected) return branch.then
    }
    return config.default
  },
  dict: <S extends Input>(item: S) => new SchemaNode<Record<string, Output<S>>>('dict').items(from(item)),
  tuple: <S extends readonly Input[]>(items: S) => new SchemaNode('tuple').alternatives(items.map(from)),
  intersect: (items: Input[]) =>
    new SchemaNode<Record<string, unknown>>('intersect').alternatives(items.map(from)),
  transform: <S extends Input, T>(item: S, fn: (value: Output<S>) => T) =>
    new SchemaNode<T>('transform').items(from(item)).map(fn),
  union: <T extends readonly unknown[]>(values: T) => {
    const node = new SchemaNode<Output<T[number]>>('union')
    return values.some((v) => isSchema(v) || typeof v === 'function')
      ? node.alternatives(
          values.map((v) => (isSchema(v) || typeof v === 'function' ? from(v as Input) : Schema.const(v))),
        )
      : node.of(...values)
  },
  array: <S extends Input>(item: S) => new SchemaNode<Output<S>[]>('array').items(from(item)),
  object: <S extends Record<string, Input>>(shape: S) =>
    new SchemaNode<Record<string, unknown>>('object').fields(
      Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, from(v)])),
    ),
}

function from(value: Input): SchemaNode {
  if (isSchema(value)) return value
  if (value === String) return Schema.string().required()
  if (value === Number) return Schema.number().required()
  if (value === Boolean) return Schema.boolean().required()
  throw new TypeError('无效的配置构型')
}

export function validPickerPath(value: string): boolean {
  return (
    value.startsWith('data/files/') &&
    value
      .slice(11)
      .split('/')
      .every(
        (part) =>
          part &&
          part !== '.' &&
          part !== '..' &&
          !/[<>:"|?*\\\x00-\x1f]/.test(part) &&
          !/[ .]$/.test(part) &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  )
}

export function isSchema(value: unknown): value is SchemaNode {
  if (value instanceof SchemaNode) return true
  if (!value || typeof value !== 'object') return false
  const node = value as Partial<SchemaNode>
  return (
    typeof node.validate === 'function' &&
    typeof node.toSettings === 'function' &&
    typeof node.defaults === 'function'
  )
}
