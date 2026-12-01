import { isDeepStrictEqual } from 'node:util'
import { publicConfig } from '../../../../src/core/config/panel.ts'
import { normalize } from '../../../../src/core/config/state/normalize.ts'
import { deepMerge } from '../../../../src/core/config/state/shared.ts'
import { DEFAULTS } from '../../../../src/core/config/shape/defaults.ts'

import { sectionsByPlugin } from '../../../../src/core/config/plugin-sections.ts'

const featureSwitches = new Set(['voice', 'imageGen', 'stickers', 'song', 'mood', 'memory'])

export function moduleDefaults(mod, cfg) {
  const sections: Record<string, any> = {}
  for (const key of mod.builtin ? sectionsByPlugin[mod.id] || [] : []) {
    sections[key] = structuredClone(DEFAULTS[key])
    if (featureSwitches.has(key) && typeof cfg[key]?.enabled === 'boolean') sections[key].enabled = cfg[key].enabled
  }
  const settings = structuredClone(mod.defaults || {})
  const flag = mod.flag && cfg.ext[mod.id]?.[mod.flag]
  if (typeof flag === 'boolean') settings[mod.flag] = flag
  return { sections, settings }
}

export function resetModuleBase(cfg, mod) {
  const { sections, settings } = moduleDefaults(mod, cfg)
  const instances = cfg.ext[mod.id]?.instances
  if (instances) settings.instances = instances
  return { ...cfg, ...sections, ext: { ...cfg.ext, [mod.id]: settings } }
}

export function resetPreview(mod, cfg, fields) {
  const reset = normalize(resetModuleBase(cfg, mod))
  const keys = mod.builtin ? sectionsByPlugin[mod.id] || [] : []
  const effective = deepMerge(mod.defaults || {}, cfg.ext[mod.id] || {})
  const changed = keys.some(key => !isDeepStrictEqual(cfg[key], reset[key])) ||
    !isDeepStrictEqual(effective, reset.ext[mod.id])
  const view = publicConfig(changed ? reset : cfg, fields)
  return { changed, sections: Object.fromEntries(keys.map(key => [key, view[key]])), settings: view.ext[mod.id] }
}
