import { tokens } from './themes.ts'

export interface PluginTheme { name: string; mode: 'light' | 'dark'; colors: string; dots: string }
const prefix = 'appearance-theme:'

export function validTheme(id: string, value: PluginTheme) {
  const palette = (input: unknown, count: number) => typeof input === 'string' &&
    input.split(' ').length === count && input.split(' ').every(color => /^#[\da-f]{6}$/i.test(color))
  return /^ext-[a-z0-9-]{1,80}$/.test(id) && typeof value?.name === 'string' && value.name.trim().length > 0 &&
    value.name.length <= 80 && ['light','dark'].includes(value.mode) && palette(value.colors,tokens.split(' ').length) && palette(value.dots,3)
}

export function themeService(id: string, theme: PluginTheme) {
  if (!validTheme(id,theme)) throw Error('主题 ID 需要 ext- 前缀、20 个色值和 3 个预览色')
  return prefix + id
}

export function registeredThemes(services): Record<string,PluginTheme> {
  const result = Object.create(null)
  for (const key of services?.names?.() || []) {
    if (!key.startsWith(prefix)) continue
    const id = key.slice(prefix.length), theme = services.get(key)
    if (validTheme(id,theme)) result[id] = theme
  }
  return result
}
