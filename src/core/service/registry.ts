export class ServiceError extends Error {
  constructor(name: string, readyWhenPresent: boolean, message: string) {
    super(message)
    this.service = name
    this.readyWhenPresent = readyWhenPresent
  }
  readonly service: string
  readonly readyWhenPresent: boolean
}

export class ServiceRegistry {
  private readonly table = new Map<string, { impl: object; provider: string }>()
  private readonly overrides = new Map<string, { impl: object; view: object }>()

  setOverride(name: string, service: object | null) {
    const before = this.has(name)
    if (service && this.overrides.get(name)?.impl === service) return
    if (service) {
      const view = new Proxy(service, { get: (target, prop, receiver) => {
        if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver)
        const base = this.table.get(name)?.impl
        const value = base && Reflect.get(base, prop)
        return typeof value === 'function' ? value.bind(base) : value
      } })
      this.overrides.set(name, { impl: service, view })
    } else this.overrides.delete(name)
    const present = this.has(name)
    if (before !== present) for (const listener of this.listeners) listener(name, present)
  }

  private readonly listeners = new Set<(name: string, present: boolean) => void>()

  onChange(listener: (name: string, present: boolean) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  provide(name: string, impl: unknown, provider = ''): () => void {
    const key = String(name || '').trim()
    if (!key || !impl || typeof impl !== 'object') throw new TypeError('服务需要名称和实现对象')
    const current = this.table.get(key)
    if (current) throw new ServiceError(key, false, `服务「${key}」已由「${current.provider}」提供，「${provider}」无法重复注册`)
    const item = { impl, provider }
    this.table.set(key, item)
    if (!this.overrides.has(key)) for (const fn of this.listeners) fn(key, true)
    return () => {
      if (this.table.get(key) !== item) return
      this.table.delete(key)
      if (!this.overrides.has(key)) for (const fn of this.listeners) fn(key, false)
    }
  }

  get<T = any>(name: string): T | null {
    return (this.overrides.get(name)?.view ?? this.table.get(name)?.impl ?? null) as T | null
  }

  provider(name: string) { return this.table.get(name)?.provider }

  has(name: string) { return this.overrides.has(name) || this.table.has(name) }

  require<T = any>(name: string): T {
    const value = this.get<T>(name)
    if (!value) throw new ServiceError(name, true, `缺少服务「${name}」，请启用对应的提供插件`)
    return value
  }

  names(): string[] { return [...new Set([...this.table.keys(), ...this.overrides.keys()])].sort() }
}
