import { sectionsByPlugin } from '../../../src/core/config/plugin-sections.ts'

import { settingsEqual as same } from './settings-equal.ts'

export function pluginChange(mod, enabled, baseline, draft) {
  const id = mod.id
  const sections = mod.builtin ? sectionsByPlugin[id] || [] : []
  const hasDraft =
    draft._resetModules?.includes(id) ||
    !same(draft.ext?.[id], baseline.ext?.[id]) ||
    sections.some((key) => !same(draft[key], baseline[key]))
  return {
    patch: { modules: { [id]: { enabled } } },
    hasDraft: Boolean(hasDraft),
    reconcile(current, saved) {
      return {
        ...current,
        modules: {
          ...current.modules,
          [id]: { ...current.modules?.[id], enabled: saved.modules[id].enabled },
        },
      }
    },
  }
}
