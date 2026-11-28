import { DEFAULTS } from '../../../../src/core/config/shape/defaults.ts'

const sectionsByPlugin: Record<string, (keyof typeof DEFAULTS)[]> = {
  browser: ['browser'], voice: ['voice'], imagegen: ['imageGen'], video: ['video'], stickers: ['stickers'],
  song: ['song'], mood: ['mood'], memory: ['memory'], purpose: ['speakUp'],
  llm: ['chatModels', 'chatEfforts'], persona: ['personaLook'],
  chat: ['group', 'merge', 'chat', 'chatRooms', 'memberFilter', 'files', 'media'],
}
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
