/** JSON settings have ordered arrays and unordered object keys; undefined keys match missing keys. */
export function settingsEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => settingsEqual(item, b[idx]))
  }
  const keysA = Object.keys(a as Record<string, unknown>).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const keysB = Object.keys(b as Record<string, unknown>).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return (
    keysA.length === keysB.length &&
    keysA.every(
      (key) =>
        Object.hasOwn(b as object, key) &&
        settingsEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}

function fieldInitialValue(field: any): unknown {
  if (!field || typeof field !== 'object') return undefined
  if (field.default !== undefined) return field.default
  if (field.type === 'dict') return {}
  if (field.type === 'bitset') return 0
  if (field.type === 'constant') return field.literal
  if (field.type === 'tuple') return Array.isArray(field.branches) ? field.branches.map(fieldInitialValue) : []
  if (field.type === 'variant') return field.branches?.length ? fieldInitialValue(field.branches[0]) : ''
  if (field.item) return []
  if (field.fields) return Object.fromEntries(field.fields.map((f: any) => [f.key, fieldInitialValue(f)]))
  if (field.type === 'boolean' || field.type === 'switch') return false
  if (field.type === 'number') return field.min ?? 0
  if (field.type === 'select') {
    const option = field.options?.[0]
    return typeof option === 'string' ? option : (option?.value ?? '')
  }
  return ''
}

function stripDefaultsFromRecord(
  rec: Record<string, unknown> | undefined,
  defaults: Record<string, unknown>,
  skipKeys: Set<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!rec || typeof rec !== 'object') return out
  for (const [k, v] of Object.entries(rec)) {
    if (v === undefined) continue
    if (!skipKeys.has(k) && !k.endsWith('Set') && Object.hasOwn(defaults, k)) {
      if (settingsEqual(v, defaults[k])) continue
      if (v === null && defaults[k] === '' && rec[k + 'Set'] !== true) continue
    }
    out[k] = v
  }
  return out
}

function moduleEffectiveDefaults(mod: any): Record<string, unknown> {
  const defs: Record<string, unknown> = { ...(mod?.defaults || {}) }
  for (const f of mod?.settings || []) {
    if (f?.key && !Object.hasOwn(defs, f.key)) {
      const init = fieldInitialValue(f)
      if (init !== undefined) defs[f.key] = init
    }
  }
  return defs
}

function normalizeBotOverrides(raw: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, any> = {}
  for (const [pluginId, pluginMap] of Object.entries(raw)) {
    if (!pluginMap || typeof pluginMap !== 'object') continue
    const cleanPlugin: Record<string, any> = {}
    for (const [botKey, entry] of Object.entries(pluginMap as Record<string, any>)) {
      if (!entry || typeof entry !== 'object') continue
      const cfg = (entry as any).config && typeof (entry as any).config === 'object' ? (entry as any).config : {}
      const cleanCfg: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(cfg)) {
        if (v !== undefined) cleanCfg[k] = v
      }
      if (Object.keys(cleanCfg).length) cleanPlugin[botKey] = { ...entry, config: cleanCfg }
    }
    if (Object.keys(cleanPlugin).length) out[pluginId] = cleanPlugin
  }
  return Object.keys(out).length ? out : undefined
}

function stripMatchingDefaults(value: unknown, baseline: unknown, defaults: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) return value
  const baseObj = baseline && typeof baseline === 'object' && !Array.isArray(baseline) ? (baseline as Record<string, unknown>) : {}
  const defObj = defaults as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue
    if (!Object.hasOwn(baseObj, k) && Object.hasOwn(defObj, k) && settingsEqual(v, defObj[k])) continue
    out[k] = stripMatchingDefaults(v, baseObj[k], defObj[k])
  }
  return out
}

/** Canonicalize draft/baseline config so reverting a field to default clears dirty cleanly. */
export function canonicalizeConfig(
  cfg: Record<string, any> | null | undefined,
  modules: any[] = [],
  rootDefaults?: Record<string, unknown>,
  baseline?: Record<string, any> | null,
): Record<string, any> {
  if (!cfg || typeof cfg !== 'object') return {}
  const next: Record<string, any> = { ...cfg }
  const byId = new Map<string, any>((modules || []).map((m) => [m.id, m]))
  if (next.ext && typeof next.ext === 'object') {
    const cleanExt: Record<string, any> = {}
    for (const [id, rawMod] of Object.entries(next.ext)) {
      if (!rawMod || typeof rawMod !== 'object') continue
      const mod = byId.get(id)
      const defs = mod ? moduleEffectiveDefaults(mod) : {}
      const cleaned = stripDefaultsFromRecord(rawMod as Record<string, unknown>, defs, new Set(['instances']))
      if (Array.isArray((rawMod as any).instances)) {
        cleaned.instances = (rawMod as any).instances.map((inst: any) => {
          if (!inst || typeof inst !== 'object') return inst
          const instCfg = stripDefaultsFromRecord(inst.config, defs, new Set())
          return { ...inst, config: instCfg }
        })
      }
      if (Object.keys(cleaned).length) cleanExt[id] = cleaned
    }
    if (Object.keys(cleanExt).length) next.ext = cleanExt
    else delete next.ext
  }
  const cleanOverrides = normalizeBotOverrides(next.botOverrides)
  if (cleanOverrides) next.botOverrides = cleanOverrides
  else delete next.botOverrides
  if (rootDefaults && baseline) {
    for (const [k, defVal] of Object.entries(rootDefaults)) {
      if (k === 'ext' || k === 'botOverrides') continue
      if (Object.hasOwn(next, k)) {
        if (!Object.hasOwn(baseline, k) && settingsEqual(next[k], defVal)) delete next[k]
        else next[k] = stripMatchingDefaults(next[k], baseline[k], defVal)
      }
    }
  }
  return next
}
