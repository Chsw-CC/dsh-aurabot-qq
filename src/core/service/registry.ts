import { activeProfile } from './profile-scope.ts'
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
  private readonly view: (name: string, provider: string | undefined, impl: object) => object
  constructor(view = (_name: string, _provider: string | undefined, impl: object) => impl) {
    this.view = view
  }

  private readonly table = new Map<string, { impl: object; provider: string }>()
  // Named providers are selectable without changing the default service used outside a profile.
  private readonly alternatives = new Map<string, Map<string, object>>()

  catalogue() {
    return this.names().flatMap(name => {
      const base = this.table.get(name)?.provider
      if (base === '@core' || name === 'database' || name === 'database-backend' || name.includes('/')) return []
      const providers = [...(this.alternatives.get(name)?.keys() || [])]
      if (base) providers.unshift(base)
      return providers.length ? [{ name, providers, defaultProvider: base || '' }] : []
    })
  }

  private readonly overrides = new Map<string, { impl: object; view: object }>()

  setOverride(name: string, service: object | null) {
    const before = this.has(name)
    if (service && this.overrides.get(name)?.impl === service) return
    if (service) {
      const view = new Proxy(service, {
        get: (target, prop, receiver) => {
          if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver)
          const base = this.table.get(name)?.impl
          const value = base && Reflect.get(base, prop)
          return typeof value === 'function' ? value.bind(base) : value
        },
      })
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

  provide(name: string, impl: unknown, provider = '', profileOnly = false): () => void {
    const key = String(name || '').trim()
    if (!key || !impl || (typeof impl !== 'object' && typeof impl !== 'function'))
      throw new TypeError('服务需要名称以及对象或函数实现')
    const current = this.table.get(key)
    const variants = this.alternatives.get(key) ?? new Map<string, object>()
    if (variants.has(provider) || (current && current.provider === provider))
      throw new ServiceError(key, false, '服务已由此插件注册：' + key)
    if (profileOnly) {
      if (!provider || provider === '@core' || current?.provider === '@core' || ['database', 'database-backend'].includes(key))
        throw new ServiceError(key, false, '此服务不支持运行方案：' + key)
      const first = !variants.size && !current && !this.overrides.has(key)
      variants.set(provider, impl)
      this.alternatives.set(key, variants)
      if (first) for (const fn of this.listeners) fn(key, true)
      return () => {
        if (variants.get(provider) !== impl) return
        variants.delete(provider)
        if (!variants.size) {
          this.alternatives.delete(key)
          if (!this.table.has(key) && !this.overrides.has(key)) for (const fn of this.listeners) fn(key, false)
        }
      }
    }
    if (current)
      throw new ServiceError(
        key,
        false,
        `服务「${key}」已由「${current.provider}」提供，「${provider}」无法重复注册。要切换服务，请先停用原提供者。`,
      )
    const item = { impl, provider }
    this.table.set(key, item)
    if (!this.overrides.has(key)) for (const fn of this.listeners) fn(key, true)
    return () => {
      if (this.table.get(key) !== item) return
      this.table.delete(key)
      if (!this.overrides.has(key) && !this.alternatives.has(key)) for (const fn of this.listeners) fn(key, false)
    }
  }

  // The legacy TTS contract returns a filename, while voice.speak returns { file, engine }.
  private usesVoice(name: string) {
    const services = activeProfile()?.services
    return name === 'tts' && !!services?.voice && !services.tts
  }

  get<T = any>(name: string): T | null {
    if (this.usesVoice(name)) {
      const voice = this.require('voice')
      return { speak: async (...args: unknown[]) => String((await voice.speak(...args))?.file ?? '') } as T
    }
    const base = this.table.get(name)
    const profile = activeProfile()
    if (profile && Object.hasOwn(profile.services, name) && base?.provider !== '@core' &&
        !['database', 'database-backend'].includes(name)) {
      const provider = profile.services[name]
      const selected = base?.provider === provider ? base.impl : this.alternatives.get(name)?.get(provider)
      if (!selected) throw new ServiceError(name, true, '运行方案「' + profile.name + '」指定的服务不可用：' + name + ' / ' + provider)
      return this.view(name, provider, selected) as T
    }
    const impl = this.overrides.get(name)?.view ?? base?.impl
    return (impl ? this.view(name, base?.provider, impl) : null) as T | null
  }

  provider(name: string): string | undefined {
    if (this.usesVoice(name)) return this.provider('voice')
    const profile = activeProfile()
    return profile && Object.hasOwn(profile.services, name) ? profile.services[name] : this.table.get(name)?.provider
  }

  has(name: string): boolean {
    if (this.usesVoice(name)) return this.has('voice')
    const profile = activeProfile()
    if (profile && Object.hasOwn(profile.services, name)) {
      const provider = profile.services[name]
      return this.table.get(name)?.provider === provider || Boolean(this.alternatives.get(name)?.has(provider))
    }
    return this.overrides.has(name) || this.table.has(name)
  }

  require<T = any>(name: string): T {
    const value = this.get<T>(name)
    if (!value) throw new ServiceError(name, true, `缺少服务「${name}」，请启用对应的提供插件`)
    return value
  }

  names(): string[] {
    return [...new Set([...this.table.keys(), ...this.overrides.keys(), ...this.alternatives.keys()])].sort()
  }
}
