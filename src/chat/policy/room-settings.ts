import type { Target } from '../../types/core/target.ts'

type Settings = Record<string, any>
const sections = ['group', 'chat', 'merge', 'memberFilter', 'files', 'media'] as const

export function chatSettingsKey(target: Pick<Target, 'platform' | 'type' | 'id'>) {
  return JSON.stringify([target.platform, target.type, target.id])
}

function object(value: unknown): value is Settings {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Only configured leaves override the shared form. Permissions and the override table are separate.
function changes(base: Settings, next: Settings) {
  const patch: Settings = {}
  for (const key of Object.keys(base)) {
    if (['overrides', 'moduleOnlyGroups', '__proto__', 'constructor', 'prototype'].includes(key) || !Object.hasOwn(next, key)) continue
    const a = base[key], b = next[key]
    if (object(a) && object(b)) {
      const nested = changes(a, b)
      if (Object.keys(nested).length) patch[key] = nested
    } else if (JSON.stringify(a) !== JSON.stringify(b)) patch[key] = b
  }
  return patch
}

export function roomSettingsDiff(base: Settings, next: Settings) {
  const patch: Settings = {}
  for (const key of sections) {
    const values = changes(base[key] || {}, next[key] || {})
    if (Object.keys(values).length) patch[key] = values
  }
  return patch
}

function apply(base: Settings, patch: Settings) {
  const result = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(base, key) || ['overrides','moduleOnlyGroups','__proto__','constructor','prototype'].includes(key)) continue
    result[key] = object(base[key]) && object(value) ? apply(base[key], value) : value
  }
  return result
}

export function roomSettings<T extends Settings>(base: T, key?: string): T {
  const patch = key && base.chatRooms?.[key]
  if (!object(patch)) return base
  const result: Settings = { ...base }
  for (const key of sections) if (object(patch[key])) result[key] = apply(base[key] || {}, patch[key])
  return result as T
}
