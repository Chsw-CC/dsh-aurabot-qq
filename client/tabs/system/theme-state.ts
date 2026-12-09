import { schemeIds, themeKey } from '../../../src/core/config/appearance-css.ts'
export type Appearance = { scheme: string; mode: string; accent: string; reducedMotion?: boolean }
export function readAppearance(storage: Storage): Appearance {
  let scheme = storage.getItem('aurabot.theme')
  if (!scheme) {
    let legacy = { palette: '', mode: '' }
    try {
      legacy = JSON.parse(storage.getItem('aurabot.appearance') || '{}') || legacy
    } catch {}
    const next = {
      scheme: storage.getItem('aurabot.appearance') ? 'default' : 'mono',
      mode: ['light', 'dark'].includes(legacy.mode) ? legacy.mode : 'system',
      accent: legacy.palette === 'rose' ? 'rose' : 'ink',
      reducedMotion: false,
    }
    writeAppearance(storage, next)
    return next
  }
  const mode = storage.getItem('aurabot.mode'),
    accent = storage.getItem('aurabot.accent'),
    reducedMotion = storage.getItem('aurabot.reducedMotion') === '1'
  return {
    scheme: schemeIds.includes(scheme) || /^ext-[a-z0-9-]{1,80}$/.test(scheme) ? scheme : 'default',
    mode: ['light', 'dark'].includes(mode) ? mode : 'system',
    accent: ['mono', 'rose'].includes(accent) ? accent : 'ink',
    reducedMotion,
  }
}
export function writeAppearance(storage: Storage, value: Appearance) {
  storage.setItem('aurabot.theme', value.scheme)
  storage.setItem('aurabot.mode', value.mode)
  storage.setItem('aurabot.accent', value.accent)
  storage.setItem('aurabot.reducedMotion', value.reducedMotion ? '1' : '0')
}
export function initialAppearance() {
  try {
    return readAppearance(localStorage)
  } catch {
    return { scheme: 'default', mode: 'system', accent: 'ink', reducedMotion: false }
  }
}
export function resolvedKey(value: Appearance, systemDark: boolean, extra = {}) {
  if (Object.hasOwn(extra, value.scheme)) return value.scheme
  return themeKey(value.scheme, value.mode === 'dark' || (value.mode === 'system' && systemDark))
}
