import { activeProfile } from '../service/profile-scope.ts'
import { profileKey, profilePlatform, type RuntimeProfile } from './runtime-profiles.ts'
import { botKey } from '../bot/instance/registry.ts'
import { roomOf } from '../bot/room.ts'
import { sectionsByPlugin } from './plugin-sections.ts'
import { instanceSettings, mergePluginSettings, type PluginFields } from './plugin-settings.ts'
import { maskPools, restorePoolKeys, type KeyPools, type RawPools } from './state/key-pool.ts'
import { allSecrets, getAt, parentOf } from './state/secrets.ts'
import { isObj, type RawConfig } from './state/shared.ts'
import type { AurabotConfig } from './shape/defaults.ts'

export interface BotOverrideEntry {
  adapterInstance?: string
  platform?: string
  botId?: string
  config: RawConfig
}

export type BotOverrideTable = Record<string, Record<string, BotOverrideEntry>>

export interface ResolvedBotRef {
  platform: string
  botId: string
  key: string
  adapterInstance?: string
}

export type BotRef =
  | string
  | null
  | undefined
  | {
      platform?: string
      botId?: string
      id?: string
      selfId?: string
      adapterInstance?: string
      chatId?: string
      bot?: {
        platform?: string
        botId?: string
        id?: string
        selfId?: string
        adapterInstance?: string
      }
      target?: { platform?: string; botId?: string }
      chat?: { chatId?: string }
      session?: BotRef
    }

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function botOverrideKey(platform: string, botId: string): string {
  return botKey(platform, botId)
}

export function parseBotOverrideKey(key: string): { platform: string; botId: string } | null {
  if (typeof key !== 'string' || !key.startsWith('[')) return null
  try {
    const parsed = JSON.parse(key)
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      const [platform, botId] = parsed
      if (platform && botId) return { platform, botId }
    }
  } catch {
    return null
  }
  return null
}

export function resolveBotRef(bot: BotRef): ResolvedBotRef | null {
  if (!bot) return null
  if (typeof bot === 'string') {
    const parsed = parseBotOverrideKey(bot)
    if (parsed) return { ...parsed, key: botKey(parsed.platform, parsed.botId) }
    const room = roomOf(bot)
    if (room?.platform && room.botId) {
      return { platform: room.platform, botId: room.botId, key: botKey(room.platform, room.botId) }
    }
    return null
  }
  if (typeof bot !== 'object') return null
  if (bot.bot && typeof bot.bot === 'object') {
    const nested = resolveBotRef(bot.bot)
    if (nested) return { ...nested, adapterInstance: nested.adapterInstance || bot.adapterInstance }
  }
  if (bot.session && typeof bot.session === 'object') {
    const nested = resolveBotRef(bot.session)
    if (nested) return { ...nested, adapterInstance: nested.adapterInstance || bot.adapterInstance }
  }
  if (bot.target && typeof bot.target === 'object') {
    const nested = resolveBotRef(bot.target)
    if (nested) return { ...nested, adapterInstance: bot.adapterInstance }
  }
  const platform = typeof bot.platform === 'string' ? bot.platform.trim() : ''
  const botId =
    typeof bot.botId === 'string' && bot.botId.trim()
      ? bot.botId.trim()
      : typeof bot.id === 'string' && bot.id.trim()
        ? bot.id.trim()
        : typeof bot.selfId === 'string' && bot.selfId.trim()
          ? bot.selfId.trim()
          : ''
  if (platform && botId) {
    return {
      platform,
      botId,
      key: botKey(platform, botId),
      ...(typeof bot.adapterInstance === 'string' && bot.adapterInstance.trim()
        ? { adapterInstance: bot.adapterInstance.trim() }
        : {}),
    }
  }
  if (typeof bot.chatId === 'string') return resolveBotRef(bot.chatId)
  if (bot.chat && typeof bot.chat.chatId === 'string') return resolveBotRef(bot.chat.chatId)
  return null
}

export function normalizeBotOverrides(raw: unknown): BotOverrideTable {
  const out: BotOverrideTable = {}
  if (!isObj(raw)) return out
  for (const [pluginId, rawPlugin] of Object.entries(raw)) {
    if (!pluginId || FORBIDDEN_KEYS.has(pluginId) || !isObj(rawPlugin)) continue
    const pluginMap: Record<string, BotOverrideEntry> = {}
    for (const [rawKey, rawEntry] of Object.entries(rawPlugin)) {
      if (!rawKey || FORBIDDEN_KEYS.has(rawKey) || !isObj(rawEntry)) continue
      const parsed = parseBotOverrideKey(rawKey)
      const platform =
        typeof rawEntry.platform === 'string' && rawEntry.platform.trim()
          ? rawEntry.platform.trim()
          : parsed?.platform || ''
      const botId =
        typeof rawEntry.botId === 'string' && rawEntry.botId.trim()
          ? rawEntry.botId.trim()
          : parsed?.botId || ''
      const adapterInstance =
        typeof rawEntry.adapterInstance === 'string' && rawEntry.adapterInstance.trim()
          ? rawEntry.adapterInstance.trim()
          : ''
      const config = isObj(rawEntry.config) ? structuredClone(rawEntry.config) : null
      if (!config || !Object.keys(config).length) continue
      const canonicalKey = platform && botId ? botKey(platform, botId) : rawKey
      if (FORBIDDEN_KEYS.has(canonicalKey)) continue
      pluginMap[canonicalKey] = {
        ...(adapterInstance ? { adapterInstance } : {}),
        ...(platform ? { platform } : {}),
        ...(botId ? { botId } : {}),
        config,
      }
    }
    if (Object.keys(pluginMap).length) out[pluginId] = pluginMap
  }
  return out
}

export function pluginDefaultConfig(
  cfg: Partial<AurabotConfig> & Record<string, any>,
  pluginId: string,
  options?: {
    defaults?: RawConfig
    fields?: readonly Partial<{ key: string; type?: string; fields?: readonly any[] }>[]
  },
): RawConfig {
  const sections = sectionsByPlugin[pluginId]
  if (sections?.length === 1) {
    const section = cfg?.[sections[0]]
    if (pluginId === 'song') return structuredClone({ ...section, ...cfg?.ext?.song })
    return isObj(section) ? structuredClone(section) : {}
  }
  if (sections && sections.length > 1) {
    const grouped: RawConfig = {}
    for (const key of sections) {
      if (Object.hasOwn(cfg || {}, key)) grouped[key] = structuredClone(cfg[key])
    }
    return grouped
  }
  const fields = options?.fields ?? []
  const defaults = options?.defaults ?? {}
  const extRaw = isObj(cfg?.ext?.[pluginId]) ? cfg.ext[pluginId] : {}
  return mergePluginSettings(defaults, instanceSettings(extRaw, fields), fields)
}

export function findBotOverrideEntry(
  cfg: { botOverrides?: BotOverrideTable } | null | undefined,
  pluginId: string,
  ref: ResolvedBotRef,
): BotOverrideEntry | undefined {
  const pluginMap = cfg?.botOverrides?.[pluginId]
  if (!isObj(pluginMap)) return undefined
  const direct = pluginMap[ref.key]
  if (direct && isObj(direct.config)) return direct
  if (ref.adapterInstance) {
    let fallback: BotOverrideEntry | undefined
    for (const entry of Object.values(pluginMap)) {
      if (
        !isObj(entry) ||
        !isObj(entry.config) ||
        entry.adapterInstance !== ref.adapterInstance ||
        (entry.platform && entry.platform !== ref.platform)
      )
        continue
      if (!entry.botId || entry.botId === entry.adapterInstance) {
        return entry
      }
      if (!fallback) fallback = entry
    }
    if (fallback) return fallback
  }
  return undefined
}

export function configForBot<T extends RawConfig = RawConfig>(
  cfg: Partial<AurabotConfig> & Record<string, any>,
  pluginId: string,
  bot?: BotRef,
  options?: {
    defaults?: RawConfig
    fields?: readonly Partial<{ key: string; type?: string; fields?: readonly any[] }>[]
  },
): T {
  const base = pluginDefaultConfig(cfg, pluginId, options)
  const ref = resolveBotRef(bot)
  if (!ref) return structuredClone(base) as T
  const entry = findBotOverrideEntry(cfg, pluginId, ref)
  const fields = options?.fields ?? []
  let inherited = entry ? mergePluginSettings(base, entry.config, fields) : base
  const profile = activeProfile(ref)
  const parent = profile?.parent && cfg.botOverrides?.[pluginId]?.[profileKey(profile.parent.id)]?.config
  if (parent) inherited = mergePluginSettings(inherited, parent, fields)
  const patch = profile && cfg.botOverrides?.[pluginId]?.[profileKey(profile.id)]?.config
  return structuredClone(patch ? mergePluginSettings(inherited, patch, fields) : inherited) as T
}

function secretPathsForPlugin(pluginId: string): string[][] {
  const sections = sectionsByPlugin[pluginId]
  if (!sections?.length) return []
  const single = sections.length === 1 ? sections[0] : ''
  const paths: string[][] = []
  for (const path of allSecrets()) {
    if (!sections.includes(path[0])) continue
    paths.push(single ? path.slice(1) : [...path])
  }
  return paths
}

function maskEntryConfig(pluginId: string, config: RawConfig, schemas: PluginFields): RawConfig {
  const masked = structuredClone(config)
  const fields = schemas.get(pluginId)
  if (fields) {
    for (const { key, type } of fields) {
      if (type !== 'password' || !Object.hasOwn(masked, key)) continue
      masked[key + 'Set'] = Boolean(masked[key])
      masked[key] = ''
    }
  }
  if (pluginId === 'voice' && isObj(masked.keyPools)) {
    maskPools(masked.keyPools as KeyPools)
  }
  for (const path of secretPathsForPlugin(pluginId)) {
    const parent = parentOf(masked, path, false)
    if (!parent) continue
    const key = path.at(-1)!
    if (!Object.hasOwn(parent, key)) continue
    parent[`${key}Set`] = Boolean(parent[key])
    parent[key] = ''
  }
  return masked
}

export function publicBotOverrides(
  botOverrides: BotOverrideTable | undefined,
  schemas: PluginFields = new Map(),
): BotOverrideTable {
  const result: BotOverrideTable = {}
  if (!isObj(botOverrides)) return result
  for (const [pluginId, pluginMap] of Object.entries(botOverrides)) {
    if (!isObj(pluginMap)) continue
    const entries: Record<string, BotOverrideEntry> = {}
    for (const [key, entry] of Object.entries(pluginMap)) {
      if (!isObj(entry) || !isObj(entry.config)) continue
      entries[key] = {
        ...(entry.adapterInstance ? { adapterInstance: entry.adapterInstance } : {}),
        ...(entry.platform ? { platform: entry.platform } : {}),
        ...(entry.botId ? { botId: entry.botId } : {}),
        config: maskEntryConfig(pluginId, entry.config, schemas),
      }
    }
    if (Object.keys(entries).length) result[pluginId] = entries
  }
  return result
}

function restoreEntryConfig(
  pluginId: string,
  incomingConfig: RawConfig,
  previousConfig: RawConfig,
  schemas: PluginFields,
): RawConfig {
  const nextConfig = structuredClone(incomingConfig)
  const fields = schemas.get(pluginId)
  if (fields) {
    for (const { key, type } of fields) {
      if (type !== 'password') continue
      const val = nextConfig[key]
      if (val === null) nextConfig[key] = ''
      else if (val === '' || val === undefined) {
        if (Object.hasOwn(previousConfig, key)) nextConfig[key] = previousConfig[key]
        else delete nextConfig[key]
      }
      delete nextConfig[key + 'Set']
    }
  }
  if (pluginId === 'voice' && isObj(incomingConfig.keyPools)) {
    nextConfig.keyPools = structuredClone(incomingConfig.keyPools)
    restorePoolKeys(
      nextConfig.keyPools as KeyPools,
      isObj(previousConfig.keyPools) ? (previousConfig.keyPools as KeyPools) : undefined,
      incomingConfig.keyPools as RawPools,
    )
  }
  for (const path of secretPathsForPlugin(pluginId)) {
    const val = getAt(incomingConfig, path)
    const parent = parentOf(nextConfig, path, val !== undefined)
    if (!parent) continue
    const key = path.at(-1)!
    if (val === null) parent[key] = ''
    else if (val === '' || val === undefined) {
      const oldVal = getAt(previousConfig, path)
      if (oldVal !== undefined) parent[key] = oldVal
      else delete parent[key]
    }
    delete parent[`${key}Set`]
    delete parent[`${key}Hint`]
  }
  return nextConfig
}

export function restoreBotOverrides(
  next: { botOverrides?: BotOverrideTable; runtimeProfiles?: RuntimeProfile[] },
  previous: { botOverrides?: BotOverrideTable; runtimeProfiles?: RuntimeProfile[] } | undefined,
  incoming: unknown,
  schemas: PluginFields = new Map(),
): void {
  const base = normalizeBotOverrides(previous?.botOverrides)
  if (!isObj(incoming)) {
    next.botOverrides = base
    return
  }
  // 拆分共享绑定时，浏览器只能传回脱敏字段。按原绑定找回服务端密钥。
  const origins = new Map<string, string>()
  for (const profile of Array.isArray(next.runtimeProfiles) ? next.runtimeProfiles : []) {
    if (profile?.bindings?.length !== 1 || !profile.bindings[0] || previous?.runtimeProfiles?.some(p => p.id === profile.id)) continue
    const binding = profile.bindings[0]
    const source = previous?.runtimeProfiles?.find(p => p.bindings.length > 1 && p.bindings.some(b =>
      b.platform === binding.platform && b.botId === binding.botId && b.groupId === binding.groupId))
    if (source) origins.set(profile.id, profileKey(source.id))
  }
  const merged: BotOverrideTable = structuredClone(base)
  for (const [pluginId, rawPlugin] of Object.entries(incoming)) {
    if (!pluginId || FORBIDDEN_KEYS.has(pluginId)) continue
    if (rawPlugin === null) {
      delete merged[pluginId]
      continue
    }
    if (!isObj(rawPlugin)) continue
    const prevPlugin = base[pluginId] ?? {}
    const nextPlugin: Record<string, BotOverrideEntry> = {}
    for (const [rawKey, rawEntry] of Object.entries(rawPlugin)) {
      if (!rawKey || FORBIDDEN_KEYS.has(rawKey) || rawEntry === null || !isObj(rawEntry)) continue
      if (!isObj(rawEntry.config) || !Object.keys(rawEntry.config).length) continue
      const parsed = parseBotOverrideKey(rawKey)
      const platform =
        typeof rawEntry.platform === 'string' && rawEntry.platform.trim()
          ? rawEntry.platform.trim()
          : parsed?.platform || ''
      const botId =
        typeof rawEntry.botId === 'string' && rawEntry.botId.trim()
          ? rawEntry.botId.trim()
          : parsed?.botId || ''
      const canonicalKey = platform && botId ? botKey(platform, botId) : rawKey
      const origin = platform === profilePlatform && origins.get(botId)
      const prevEntry = prevPlugin[canonicalKey] ?? prevPlugin[rawKey] ?? (origin ? prevPlugin[origin] : undefined)
      const restored = restoreEntryConfig(
        pluginId,
        rawEntry.config,
        isObj(prevEntry?.config) ? prevEntry.config : {},
        schemas,
      )
      if (!Object.keys(restored).length) continue
      const adapterInstance =
        typeof rawEntry.adapterInstance === 'string' && rawEntry.adapterInstance.trim()
          ? rawEntry.adapterInstance.trim()
          : prevEntry?.adapterInstance
      nextPlugin[canonicalKey] = {
        ...(adapterInstance ? { adapterInstance } : {}),
        ...(platform ? { platform } : {}),
        ...(botId ? { botId } : {}),
        config: restored,
      }
    }
    if (Object.keys(nextPlugin).length) merged[pluginId] = nextPlugin
    else delete merged[pluginId]
  }
  next.botOverrides = merged
}

export function pruneBotOverridesForAdapter(
  botOverrides: BotOverrideTable | undefined,
  matcher: {
    adapterInstance: string
    matchesScope?: (scope: { platform: string; botId?: string }) => boolean
  },
): BotOverrideTable {
  const out: BotOverrideTable = {}
  if (!isObj(botOverrides)) return out
  for (const [pluginId, pluginMap] of Object.entries(botOverrides)) {
    if (!isObj(pluginMap)) continue
    const kept: Record<string, BotOverrideEntry> = {}
    for (const [key, entry] of Object.entries(pluginMap)) {
      if (!isObj(entry)) continue
      const parsed = parseBotOverrideKey(key)
      const platform = entry.platform || parsed?.platform || ''
      const botId = entry.botId || parsed?.botId || ''
      const hitInstance = Boolean(
        matcher.adapterInstance && entry.adapterInstance === matcher.adapterInstance,
      )
      const hitScope = Boolean(
        matcher.matchesScope && platform && matcher.matchesScope({ platform, botId }),
      )
      if (hitInstance || hitScope) continue
      kept[key] = structuredClone(entry)
    }
    if (Object.keys(kept).length) out[pluginId] = kept
  }
  return out
}
