import type { Target } from '../../types/core/target.ts'

export interface ProfileBinding {
  platform: string
  botId: string
  groupId: string // 空串表示该适配器的默认方案
}

export interface RuntimeProfile {
  id: string
  name: string
  persona: string
  model?: string
  services: Record<string, string>
  proxy: string
  bindings: ProfileBinding[]
  isolate: string[]
}

export const profilePlatform = '@profile'
export const profileKey = (id: string) => JSON.stringify([profilePlatform, id])

const safe = (s: unknown) => typeof s === 'string' && s.trim() && !['__proto__', 'constructor', 'prototype'].includes(s)
export function profileError(rows: RuntimeProfile[]): string {
  if (!Array.isArray(rows)) return '运行方案格式不正确'
  const ids = new Set<string>(), routes = new Set<string>()
  for (const row of rows) {
    if (!row || !safe(row.id) || !/^[a-zA-Z0-9_-]{1,64}$/.test(row.id) || ids.has(row.id))
      return '运行方案 ID 无效或重复'
    ids.add(row.id)
    if (!safe(row.name) || typeof row.persona !== 'string' || !/^[a-zA-Z0-9_-]{0,40}$/.test(row.persona))
      return '请填写运行方案名称并选择有效人格'
    if (!row.services || typeof row.services !== 'object' || Array.isArray(row.services) ||
        Object.entries(row.services).some(([key, value]) => !safe(key) || !safe(value)) ||
        !Array.isArray(row.isolate) || row.isolate.some(id => !safe(id))) return '运行方案服务或隔离项无效'
    if (row.model && (typeof row.model !== 'string' || !/^[^:]+::.+$/.test(row.model))) return '运行方案模型无效'
    if (typeof row.proxy !== 'string') return '代理地址无效'
    if (row.proxy && row.services.http && row.services.http !== 'http')
      return '使用社区 HTTP 服务时，请清空内置 HTTP 代理，在对应插件中配置代理'
    if (row.proxy) {
      try {
        const u = new URL(row.proxy)
        if (!['http:', 'https:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:'].includes(u.protocol)
          || !u.hostname || u.port === '0' || u.username || u.password || u.search || u.hash
          || (u.pathname && u.pathname !== '/')) throw Error()
      } catch { return '运行方案代理请填写 HTTP 或 SOCKS 地址，不包含账号、密码及路径' }
    }
    if (!Array.isArray(row.bindings)) return '运行方案绑定格式不正确'
    for (const binding of row.bindings) {
      if (!binding || !safe(binding.platform) || !safe(binding.botId) || typeof binding.groupId !== 'string'
        || binding.groupId.trim() !== binding.groupId) return '运行方案的适配器或群号无效'
      const key = JSON.stringify([binding.platform, binding.botId, binding.groupId])
      if (routes.has(key)) return '同一适配器的群聊或默认方案只能绑定一次'
      routes.add(key)
    }
  }
  return ''
}

export function profilesFor(cfg: { runtimeProfiles?: RuntimeProfile[] }, target?: Target | null) {
  let group: RuntimeProfile | undefined
  let fallback: RuntimeProfile | undefined
  if (target) for (const profile of cfg?.runtimeProfiles || []) {
    for (const binding of profile.bindings) {
      if (binding.platform !== target.platform || binding.botId !== target.botId) continue
      if (!binding.groupId) fallback = profile
      else if (target.type !== 'private' && binding.groupId === String(target.id)) group = profile
    }
  }
  return { group, fallback }
}

export type EffectiveProfile = RuntimeProfile & { parent?: RuntimeProfile }

export function profileFor(cfg: { runtimeProfiles?: RuntimeProfile[] }, target?: Target | null): EffectiveProfile | undefined {
  const { group, fallback } = profilesFor(cfg, target)
  if (!group || !fallback || group === fallback) return group || fallback
  const services = { ...fallback.services, ...group.services }
  return {
    ...group, parent: fallback, services,
    persona: group.persona || fallback.persona,
    model: group.model || fallback.model,
    proxy: services.http && services.http !== 'http' ? '' : group.proxy || fallback.proxy,
  }
}

export function profilePartition(profile: EffectiveProfile | undefined, plugin: string) {
  if (profile?.isolate.includes(plugin)) return profile.id
  return profile?.parent?.isolate.includes(plugin) ? profile.parent.id : ''
}

// 修改单个绑定时才拆分旧的共享方案，保留已有插件字段。
export function editBinding<T extends {
  runtimeProfiles: RuntimeProfile[]
  botOverrides?: Record<string, Record<string, any>>
}>(cfg: T, binding: ProfileBinding, patch: Partial<Pick<RuntimeProfile, 'persona' | 'model' | 'services' | 'proxy' | 'isolate'>>, label: string) {
  const matches = (b: ProfileBinding) => b.platform === binding.platform && b.botId === binding.botId && b.groupId === binding.groupId
  const source = cfg.runtimeProfiles.find(row => row.bindings.some(matches))
  const split = source && source.bindings.length > 1
  const id = source && !split ? source.id : 'p-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')
  const row: RuntimeProfile = {
    persona: '', services: {}, proxy: '', isolate: [], ...source, ...patch,
    id, name: source && !split ? source.name : label, bindings: [binding],
  }
  const rows = cfg.runtimeProfiles.map(item => item !== source ? item : split
    ? { ...item, bindings: item.bindings.filter(b => !matches(b)) } : row)
  if (!source || split) rows.push(row)
  const botOverrides = { ...cfg.botOverrides }
  if (split) for (const [plugin, entries] of Object.entries(botOverrides)) {
    const entry = entries[profileKey(source.id)]
    if (entry) botOverrides[plugin] = { ...entries, [profileKey(id)]: { ...entry, botId: id } }
  }
  return { ...cfg, runtimeProfiles: rows, botOverrides }
}
