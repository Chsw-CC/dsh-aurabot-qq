import { profileKey, profilePlatform } from '../../../src/core/config/runtime-profiles.ts'
import { settingsEqual } from '../../core/ui/settings-equal.ts'
import { sectionsByPlugin } from '../../../src/core/config/plugin-sections.ts'

export interface BotScopeOption {
  key: string
  platform: string
  botId: string
  adapterInstance?: string
  label: string
  shortLabel: string
  parent?: BotScopeOption
  online: boolean
  hasOverride: boolean
  added: boolean
}

const UNSCOPED_PLUGINS = new Set(['database', 'logger', 'llm', 'persona'])

const PLATFORM_LABELS: Record<string, string> = {
  qq: 'QQ',
  telegram: 'Telegram',
  discord: 'Discord',
  satori: 'Satori',
  yunhu: '云湖',
  iirose: '蔷薇花园',
  bilibili: '哔哩哔哩',
  sandbox: '沙盒测试',
}

function formatPlatform(id: string): string {
  return PLATFORM_LABELS[id] || id
}

function formatAccountName(
  row: { nickname?: string; appId?: string; selfId?: string } | undefined,
  fallback: string,
): string {
  const nickname = row?.nickname?.trim()
  const selfId = String(row?.appId || row?.selfId || '').trim()
  if (nickname && selfId && nickname !== selfId) return `${nickname}（${selfId}）`
  return nickname || selfId || fallback
}

export function supportsAdapterScope(mod: any, instance?: string): boolean {
  if (!mod || instance) return false
  if (mod.kind === 'adapter' || mod.databaseBackend) return false
  if (mod.botScoped === false) return false
  if (UNSCOPED_PLUGINS.has(mod.id)) return false
  return true
}

function parseOverrideKey(key: string): { platform: string; botId: string } | null {
  if (typeof key !== 'string' || !key.startsWith('[')) return null
  try {
    const parsed = JSON.parse(key)
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      return { platform: parsed[0], botId: parsed[1] }
    }
  } catch {}
  return null
}

export function collectBotScopeOptions(
  st: any,
  draft: any,
  pluginId: string,
  pendingKeys: readonly string[] = [],
): BotScopeOption[] {
  const seen = new Map<string, BotScopeOption>()
  const pendingSet = new Set(pendingKeys)
  const existing = (draft?.botOverrides || st?.config?.botOverrides || {})[pluginId] || {}
  const existingEntries = Object.entries<any>(existing)
  const matchedExisting = new Set<string>()
  const connections: any[] = Array.isArray(st?.connections) ? st.connections : []
  const instanceCounts = new Map<string, number>()
  for (const row of connections) {
    const inst = String(row?.instanceId || row?.instance || '').trim()
    if (inst) instanceCounts.set(inst, (instanceCounts.get(inst) || 0) + 1)
  }

  const add = (opt: BotScopeOption) => {
    const prev = seen.get(opt.key)
    if (!prev) {
      seen.set(opt.key, opt)
      return
    }
    seen.set(opt.key, {
      ...prev,
      ...(opt.online && !prev.online ? opt : {}),
      adapterInstance: prev.adapterInstance || opt.adapterInstance,
      hasOverride: prev.hasOverride || opt.hasOverride,
      added: prev.added || opt.added,
    })
  }

  for (const row of connections) {
    const instanceId = String(row?.instanceId || row?.instance || '').trim()
    const platform = String(row?.platform || '').trim()
    const botId = String(row?.id || instanceId).trim()
    if (!platform && !instanceId) continue
    const defaultKey = platform && botId ? JSON.stringify([platform, botId]) : instanceId
    let key = defaultKey
    if (Object.hasOwn(existing, defaultKey)) {
      matchedExisting.add(defaultKey)
    } else if (instanceId) {
      const singleForInstance = (instanceCounts.get(instanceId) || 0) <= 1
      const found = existingEntries.find(([entryKey, entry]) => {
        if (matchedExisting.has(entryKey) || !entry || typeof entry !== 'object') return false
        if (entry.adapterInstance !== instanceId) return false
        if (entry.platform && platform && entry.platform !== platform) return false
        return singleForInstance || !entry.botId || entry.botId === instanceId
      })
      if (found) {
        key = found[0]
        matchedExisting.add(found[0])
      }
    }
    const entry = existing[key]
    const hasOverride = Boolean(entry?.config && Object.keys(entry.config).length > 0)
    const pLabel = platform ? formatPlatform(platform) : instanceId || '适配器'
    const name = formatAccountName(row, botId || instanceId || '未命名')
    const shortLabel = `${pLabel} · ${name}`
    const isDisabled =
      row?.stage === 'disabled' || row?.enabled === false || row?.reason === '已停用'
    const isOnline = row?.status === 'online' && !isDisabled
    const isConnecting =
      !isDisabled && (row?.status === 'connecting' || row?.stage === 'connecting')
    const suffix = isDisabled
      ? '（已停用）'
      : isOnline
        ? ''
        : isConnecting
          ? '（连接中）'
          : '（离线）'
    add({
      key,
      platform: platform || entry?.platform || '',
      botId: botId || entry?.botId || instanceId,
      adapterInstance: instanceId || entry?.adapterInstance || undefined,
      label: `${shortLabel}${suffix}`,
      shortLabel,
      online: isOnline,
      hasOverride,
      added: hasOverride || pendingSet.has(key) || pendingSet.has(defaultKey),
    })
  }

  for (const profile of draft?.runtimeProfiles || []) {
    const key = profileKey(profile.id)
    const label = '角色 · ' + profile.name
    const first = profile.bindings[0]
    const parent = first && profile.bindings.every(b => b.platform === first.platform && b.botId === first.botId)
      ? [...seen.values()].find(o => o.platform === first.platform && o.botId === first.botId)
      : undefined
    add({ key, label, shortLabel: label, platform: profilePlatform, botId: profile.id, parent,
      online: false, hasOverride: Boolean(Object.keys(existing[key]?.config || {}).length), added: true })
  }

  for (const profile of draft?.runtimeProfiles || []) {
    const scope = seen.get(profileKey(profile.id))
    const binding = profile.bindings[0]
    if (!scope?.parent || !binding?.groupId || profile.bindings.length !== 1) continue
    const fallback = draft.runtimeProfiles.find(p => p.bindings.some(b =>
      b.platform === binding.platform && b.botId === binding.botId && !b.groupId))
    if (fallback) scope.parent = seen.get(profileKey(fallback.id)) || scope.parent
  }

  for (const [key, entry] of existingEntries) {
    if (!entry || matchedExisting.has(key) || seen.has(key)) continue
    const parsed = parseOverrideKey(key)
    const platform = String(entry.platform || parsed?.platform || '').trim()
    const botId = String(entry.botId || parsed?.botId || entry.adapterInstance || key).trim()
    const pLabel = platform ? formatPlatform(platform) : ''
    const shortLabel = pLabel ? `${pLabel} · ${botId}` : botId
    const hasOverride = Boolean(entry.config && Object.keys(entry.config).length > 0)
    add({
      key,
      platform,
      botId,
      adapterInstance: entry.adapterInstance,
      label: `${shortLabel}（已保存配置）`,
      shortLabel,
      online: false,
      hasOverride,
      added: true,
    })
  }

  return [...seen.values()]
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function deepMergePlain(base: any, override: any): any {
  if (!isPlainObject(override)) return override === undefined ? base : override
  const out: Record<string, any> = isPlainObject(base) ? { ...base } : {}
  for (const [key, val] of Object.entries(override)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = deepMergePlain(out[key], val)
    } else if (val !== undefined) {
      out[key] = val
    }
  }
  return out
}

function diffPlain(base: any, next: any, prevOverride?: any): Record<string, any> {
  const out: Record<string, any> = {}
  if (!isPlainObject(next)) return out
  const baseObj = isPlainObject(base) ? base : {}
  const prevObj = isPlainObject(prevOverride) ? prevOverride : {}
  for (const [key, val] of Object.entries(next)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (key.endsWith('Set') && val === true && prevObj[key] === true) {
      const secretKey = key.slice(0, -3)
      if (next[secretKey] !== null) {
        out[key] = true
        if (out[secretKey] === undefined && next[secretKey] !== undefined)
          out[secretKey] = next[secretKey]
        continue
      }
    }
    if (val === null && (prevObj[key + 'Set'] === true || baseObj[key + 'Set'] === true)) {
      out[key] = null
      continue
    }
    if (settingsEqual(val, baseObj[key])) continue
    if (isPlainObject(val) && isPlainObject(baseObj[key])) {
      const nested = diffPlain(baseObj[key], val, prevObj[key])
      if (Object.keys(nested).length) out[key] = nested
    } else {
      out[key] = val
    }
  }
  return out
}

export function buildScopedDraft(
  draft: any,
  pluginId: string,
  activeBot: BotScopeOption | null,
): any {
  if (!draft || !activeBot) return draft
  if (activeBot.parent) draft = buildScopedDraft(draft, pluginId, activeBot.parent)
  const sections = sectionsByPlugin[pluginId]
  const overrideCfg = draft?.botOverrides?.[pluginId]?.[activeBot.key]?.config || {}
  if (sections?.length === 1) {
    const sec = sections[0]
    return { ...draft, [sec]: deepMergePlain(draft[sec] || {}, overrideCfg) }
  }
  if (sections && sections.length > 1) {
    const next = { ...draft }
    for (const sec of sections) next[sec] = deepMergePlain(draft[sec] || {}, overrideCfg[sec] || {})
    return next
  }
  return {
    ...draft,
    ext: {
      ...(draft.ext || {}),
      [pluginId]: deepMergePlain(draft.ext?.[pluginId] || {}, overrideCfg),
    },
  }
}

export function applyScopedDraftUpdate(
  current: any,
  nextScoped: any,
  pluginId: string,
  activeBot: BotScopeOption,
): any {
  const sections = sectionsByPlugin[pluginId]
  const inherited = activeBot.parent ? buildScopedDraft(current, pluginId, activeBot.parent) : current
  const prevOverride = current?.botOverrides?.[pluginId]?.[activeBot.key]?.config || {}
  let nextOverride: Record<string, any> = {}
  let rest: any
  if (sections?.length === 1) {
    const sec = sections[0]
    nextOverride = diffPlain(inherited[sec] || {}, nextScoped[sec] || {}, prevOverride)
    rest = { ...nextScoped, [sec]: current[sec] }
  } else if (sections && sections.length > 1) {
    rest = { ...nextScoped }
    for (const sec of sections) {
      const changed = diffPlain(inherited[sec] || {}, nextScoped[sec] || {}, prevOverride[sec])
      if (Object.keys(changed).length) nextOverride[sec] = changed
      rest[sec] = current[sec]
    }
  } else {
    nextOverride = diffPlain(
      inherited.ext?.[pluginId] || {},
      nextScoped.ext?.[pluginId] || {},
      prevOverride,
    )
    rest = {
      ...nextScoped,
      ext: {
        ...(nextScoped.ext || {}),
        [pluginId]: current.ext?.[pluginId],
      },
    }
  }
  const prevOverrides = { ...(rest.botOverrides || {}) }
  const prevPlugin = { ...(prevOverrides[pluginId] || {}) }
  if (Object.keys(nextOverride).length > 0) {
    prevPlugin[activeBot.key] = {
      ...(activeBot.adapterInstance ? { adapterInstance: activeBot.adapterInstance } : {}),
      ...(activeBot.platform ? { platform: activeBot.platform } : {}),
      ...(activeBot.botId ? { botId: activeBot.botId } : {}),
      config: nextOverride,
    }
    prevOverrides[pluginId] = prevPlugin
  } else {
    delete prevPlugin[activeBot.key]
    if (Object.keys(prevPlugin).length) prevOverrides[pluginId] = prevPlugin
    else delete prevOverrides[pluginId]
  }
  return { ...rest, botOverrides: prevOverrides }
}

export function buildScopedFieldDefaults(
  baseDefaults: any,
  draft: any,
  pluginId: string,
  activeBot: BotScopeOption | null,
): any {
  if (!activeBot || !draft) return baseDefaults
  if (activeBot.parent) draft = buildScopedDraft(draft, pluginId, activeBot.parent)
  const sections = sectionsByPlugin[pluginId]
  if (sections?.length) {
    const next = { ...baseDefaults }
    for (const sec of sections) {
      if (draft[sec] !== undefined) next[sec] = draft[sec]
    }
    return next
  }
  return {
    ...baseDefaults,
    ext: {
      ...(baseDefaults?.ext || {}),
      [pluginId]: { ...(baseDefaults?.ext?.[pluginId] || {}), ...(draft.ext?.[pluginId] || {}) },
    },
  }
}
