export function lazyProxy(get: () => Record<string, any> | null): Record<string, any> {
  return new Proxy({} as Record<string, any>, {
    get(_, k) {
      const t = get()
      if (!t) return undefined
      const v = t[k as string]
      return typeof v === 'function' ? v.bind(t) : v
    },
    has: (_, k) => Boolean(get() && (k as string) in (get() as object)),
  })
}

export const isObj = (v: unknown): v is Record<string, any> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function deepMerge(base: unknown, over: unknown): any {
  if (!isObj(over)) return over === undefined ? base : over
  const out: Record<string, any> = { ...(isObj(base) ? base : {}) }
  for (const [k, v] of Object.entries(over))
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v
  return out
}
