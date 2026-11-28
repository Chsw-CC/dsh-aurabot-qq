import { sectionsByPlugin } from '../../../src/core/config/plugin-sections.ts'

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)

function keepEdits(before, current, saved) {
  if (same(before, current)) return saved
  if (!object(before) || !object(current) || !object(saved)) return current
  const next = { ...saved }
  for (const key of new Set([...Object.keys(before), ...Object.keys(current)])) {
    if (same(before[key], current[key])) continue
    if (!Object.hasOwn(current, key)) delete next[key]
    else next[key] = keepEdits(before[key], current[key], saved[key])
  }
  return next
}

export function pluginChange(mod, enabled, baseline, draft) {
  const id = mod.id
  const reset = enabled && draft._resetModules?.includes(id)
  const own = enabled && (reset || !same(draft.ext?.[id], baseline.ext?.[id]))
  const keys = enabled && mod.builtin ? (sectionsByPlugin[id] || []).filter(k => !same(draft[k], baseline[k])) : []
  const patch: Record<string, any> = { modules: { [id]: { enabled } } }
  if (own) patch.ext = { [id]: draft.ext?.[id] || {} }
  if (reset) patch._resetModules = [id]
  for (const key of keys) patch[key] = draft[key]
  const expected = Object.fromEntries(keys.filter(k => ['group', 'memberFilter', 'chatRooms'].includes(k)).map(k => [k, baseline[k]]))
  if (keys.includes('memory') && !same(draft.memory?.passiveGroups, baseline.memory?.passiveGroups))
    expected.passiveGroups = baseline.memory?.passiveGroups
  if (Object.keys(expected).length) patch._groupSettingsBase = expected
  function reconcile(current, saved, preserve = true) {
    const next = { ...current, modules: { ...current.modules, [id]: saved.modules[id] } }
    const adopt = (before, value, stored) => preserve ? keepEdits(before, value, stored) : stored
    if (own || (enabled && saved.ext?.[id] !== undefined)) {
      const ext = { ...current.ext }
      const value = adopt(draft.ext?.[id], ext[id], saved.ext?.[id])
      if (value === undefined) delete ext[id]
      else ext[id] = value
      next.ext = ext
    }
    for (const key of keys) next[key] = adopt(draft[key], current[key], saved[key])
    if (reset && current._resetModules) {
      const rest = current._resetModules.filter(moduleId => moduleId !== id)
      if (rest.length) next._resetModules = rest
      else delete next._resetModules
    }
    return next
  }
  return { patch, hasDraft: Boolean(own || keys.length), reconcile }
}
