export const cloudProviders = ['fish-free', 'breeze', 'minimax', 'volcano', 'http'] as const
export type CloudProvider = (typeof cloudProviders)[number]

export interface KeyAccount {
  id: string
  name: string

  origin?: string
  apiKey: string

  apiKeySet?: boolean
}

export interface KeyPool {
  strategy: 'balanced' | 'ordered'
  accounts: KeyAccount[]
}

export type KeyPools = Partial<Record<CloudProvider, KeyPool>>

export type RawPool = { strategy?: unknown; accounts?: unknown } | null | undefined
export type RawPools = Partial<Record<CloudProvider, RawPool>>

interface RawAccount {
  id?: unknown
  name?: unknown
  origin?: unknown
  apiKey?: unknown
}

export interface ProviderError {
  status?: number
  retryAfter?: string | null
  shared?: boolean
}

interface KeySlot {
  busy: number
  turn: number
  until: number
}

export function normalizePools(raw: RawPools | null | undefined): KeyPools {
  const out: KeyPools = {}
  for (const id of cloudProviders) {
    const pool = raw?.[id]
    if (!pool || typeof pool !== 'object') continue
    const seen = new Set<string>()
    const accounts: KeyAccount[] = []
    for (const row of (Array.isArray(pool.accounts) ? pool.accounts : []) as RawAccount[]) {
      if (!row || typeof row.id !== 'string' || !/^[\w-]{1,80}$/.test(row.id) || seen.has(row.id))
        continue
      seen.add(row.id)
      accounts.push({
        id: row.id,
        name: String(row.name || '')
          .trim()
          .slice(0, 80),
        ...(id === 'http' && { origin: String(row.origin || '') }),
        apiKey: String(row.apiKey || '').trim(),
      })
    }
    out[id] = { strategy: pool.strategy === 'ordered' ? 'ordered' : 'balanced', accounts }
  }
  return out
}

export function maskPools(pools: KeyPools | undefined): void {
  for (const p of Object.values(pools || {})) {
    for (const a of p?.accounts || []) {
      a.apiKeySet = Boolean(a.apiKey)
      a.apiKey = ''
    }
  }
}

export function restorePoolKeys(
  next: KeyPools,
  previous: KeyPools | undefined,
  incoming: RawPools | null | undefined,
): void {
  for (const id of cloudProviders) {
    const pool = incoming?.[id]
    const rows = Array.isArray(pool?.accounts) ? (pool.accounts as RawAccount[]) : null
    if (!rows) continue
    const old = new Map((previous?.[id]?.accounts || []).map((a) => [a.id, a.apiKey]))
    const previousRows = previous?.[id]?.accounts || []
    next[id] = {
      ...next[id],
      strategy: next[id]?.strategy || 'balanced',
      accounts: rows.map((a) => ({
        id: String(a?.id ?? ''),
        name: String(a?.name ?? ''),
        ...(id === 'http' &&
          !a?.apiKey && {
            origin: previousRows.find((x) => x.id === a?.id)?.origin || String(a?.origin ?? ''),
          }),
        apiKey: a?.apiKey === null ? '' : String(a?.apiKey || old.get(String(a?.id ?? '')) || ''),
      })),
    }
  }
}

export function retryDelay(header: unknown, now: number): number | null {
  const h = String(header ?? '').trim()
  if (/^\d+(?:\.\d+)?$/.test(h)) {
    const ms = Number(h) * 1000
    if (Number.isFinite(ms)) return ms
  }
  const date = /[a-z]/i.test(h) ? Date.parse(h) : NaN
  return Number.isFinite(date) ? Math.max(0, date - now) : null
}

export interface RateMeta {
  status: number
  retryAfter: string | null
  shared: boolean
}

export function rateMeta(response: Response, status = response.status): RateMeta {
  const scope =
    response.headers.get('x-ratelimit-scope') || response.headers.get('ratelimit-scope') || ''
  return {
    status,
    retryAfter: response.headers.get('retry-after'),
    shared:
      /^(?:global|shared|service|org(?:anization)?|ip)$/i.test(scope) ||
      response.headers.get('x-ratelimit-global') === 'true',
  }
}

export type KeyRequest<T> = (key?: string) => Promise<T>

export function createKeyRouter(now: () => number = Date.now) {
  const states = new Map<string, { keys: Map<string, KeySlot>; until: number }>()
  let serial = 0
  return async function run<T>(
    id: string,
    primary: string | undefined,
    pool: KeyPool | undefined,
    request: KeyRequest<T>,
    trackSingle = false,
  ): Promise<T> {
    const extra = (pool?.accounts?.map((a) => a.apiKey?.trim()).filter(Boolean) || []) as string[]
    if (!extra.length && (!primary || (!trackSingle && !states.has(id)))) return request(primary)
    const keys = [...new Set([primary?.trim(), ...extra].filter(Boolean))] as string[]
    let state = states.get(id)
    if (!state) {
      state = { keys: new Map(), until: 0 }
      states.set(id, state)
    }
    for (const key of state.keys.keys()) {
      const slot = state.keys.get(key)
      if (!keys.includes(key) && slot && !slot.busy && slot.until <= now()) state.keys.delete(key)
    }
    const entries = keys.map((key) => {
      let slot = state.keys.get(key)
      if (!slot) {
        slot = { busy: 0, turn: 0, until: 0 }
        state.keys.set(key, slot)
      }
      return { key, slot }
    })
    const tried = new Set<KeySlot>()
    const start = now()
    let last: number | undefined
    while (now() >= state.until) {
      const candidates = entries.filter(({ slot }) => !tried.has(slot) && slot.until <= now())
      if (pool?.strategy !== 'ordered')
        candidates.sort((a, b) => a.slot.busy - b.slot.busy || a.slot.turn - b.slot.turn)
      if (!candidates.length || tried.size >= 4 || (tried.size && now() - start >= 5000)) break
      const { key, slot } = candidates[0]
      tried.add(slot)
      slot.busy++
      slot.turn = ++serial
      try {
        return await request(key)
      } catch (error) {
        const e = error as ProviderError
        const at = now()
        const ms = retryDelay(e?.retryAfter, at)
        const code = Number(e?.status ?? 0)
        if ((e?.shared && code === 429) || code >= 500) {
          state.until = Math.max(state.until, at + (ms ?? (code === 429 ? 30000 : 5000)))
          throw error
        }
        if (![401, 402, 429].includes(code)) throw error
        slot.until = Math.max(
          slot.until,
          at + (ms ?? (code === 429 ? 30000 : code === 401 ? 300000 : 900000)),
        )
        last = code
      } finally {
        slot.busy--
      }
    }

    throw new Error(
      state.until > now()
        ? '语音服务暂时限流，请稍后再试'
        : '当前没有可用的语音账号' + (last ? `（HTTP ${last}）` : '，请稍后再试'),
    )
  }
}
