import { join } from 'node:path'
import {
  clampInt,
  clockOf,
  isPlainObject,
  localDateKey,
  readJsonFile,
  resolveDir,
  writeJsonFile,
  MINUTE,
  VERSION,
} from './helpers.ts'

export interface CreateSharedBudgetOptions {
  room?: string
  dataDir?: string
  now?: () => number
  log?: (message: string) => void
  dailyMax?: number
  minGapMs?: number
}

export interface SetLimitsOptions {
  source?: string
  dailyMax?: number
  minGapMs?: number
  sharedDailyMax?: number
}
export interface TryAcquireOptions {
  reserveId?: string
  source?: string
  at?: number
}
export interface SettleOptions {
  refund?: boolean
  at?: number
}

const BUDGET_REGISTRY = new Map()

function normalizeBudgetState(raw, at, room) {
  const src = isPlainObject(raw) ? raw : {}
  const s = {
    version: VERSION,
    room: String(room ?? ''),
    day: typeof src.day === 'string' ? src.day : localDateKey(at),
    used: clampInt(src.used, 0, 0, 99999),
    lastSettledAt: Number(src.lastSettledAt) || 0,

    dailyMax: Number(src.dailyMax) > 0 ? Math.round(Number(src.dailyMax)) : 0,
    minGapMs: clampInt(src.minGapMs, 0, 0, 24 * 60 * MINUTE),
    sourceLimits: {},
    inFlight: [],
  }
  const limits = isPlainObject(src.sourceLimits) ? src.sourceLimits : {}
  for (const [name, lim] of Object.entries(limits)) {
    if (!isPlainObject(lim)) continue
    s.sourceLimits[name] = {
      dailyMax: clampInt((lim as any).dailyMax, 0, 0, 999),
      minGapMs: clampInt((lim as any).minGapMs, 0, 0, 24 * 60 * MINUTE),
    }
  }
  return s
}

export function createSharedBudget({
  room,
  dataDir,
  now,
  log,
  dailyMax,
  minGapMs,
}: CreateSharedBudgetOptions = {}) {
  const clock = clockOf(now)
  const dir = resolveDir(dataDir, room)
  const scope = String(room ?? '')
  const regKey = `${dir || '<memory>'}|${scope}`
  if (BUDGET_REGISTRY.has(regKey)) return BUDGET_REGISTRY.get(regKey)

  const file = () => (dir ? join(dir, 'shared-budget.json') : '')
  const t0 = clock()
  const state = normalizeBudgetState(readJsonFile(file(), null), t0, scope)
  if (Number(dailyMax) > 0) state.dailyMax = Math.round(Number(dailyMax))
  if (Number(minGapMs) > 0) state.minGapMs = Math.round(Number(minGapMs))

  const persist = () => writeJsonFile(file(), { ...state, inFlight: [] }, log)

  function rollDay(at) {
    const day = localDateKey(at)
    if (state.day !== day) {
      state.day = day
      state.used = 0
      state.lastSettledAt = 0
    }
  }

  function limits() {
    return {
      dailyMax: state.dailyMax > 0 ? state.dailyMax : Infinity,
      minGapMs: Math.max(0, Number(state.minGapMs) || 0),
    }
  }

  function setLimits({
    source,
    dailyMax: srcDailyMax,
    minGapMs: srcMinGap,
    sharedDailyMax,
  }: SetLimitsOptions = {}) {
    const name = String(source ?? '').trim() || 'unknown'
    state.sourceLimits[name] = {
      dailyMax: clampInt(srcDailyMax, 0, 0, 999),
      minGapMs: clampInt(srcMinGap, 0, 0, 24 * 60 * MINUTE),
    }
    if (sharedDailyMax !== undefined && sharedDailyMax !== null) {
      const n = Number(sharedDailyMax)
      state.dailyMax = Number.isFinite(n) && n > 0 ? Math.round(n) : 0
    }
    return limits()
  }

  function tryAcquire({ reserveId, source, at }: TryAcquireOptions = {}) {
    const t = Number(at) || clock()
    rollDay(t)
    const lim = limits()
    const usedTotal = state.used + state.inFlight.length
    if (usedTotal >= lim.dailyMax) {
      return {
        ok: false,
        reason: 'budget',
        detail: `shared:${usedTotal}/${lim.dailyMax}`,
        source: String(source ?? ''),
      }
    }
    if (lim.minGapMs > 0 && state.lastSettledAt > 0 && t - state.lastSettledAt < lim.minGapMs) {
      return {
        ok: false,
        reason: 'cooldown',
        detail: 'shared:min-gap',
        source: String(source ?? ''),
      }
    }
    if (state.inFlight.length >= 1) {
      return { ok: false, reason: 'busy', detail: 'shared:in-flight', source: String(source ?? '') }
    }
    state.inFlight.push({ reserveId: String(reserveId ?? ''), source: String(source ?? ''), at: t })
    persist()
    return { ok: true, day: state.day, used: state.used }
  }

  function settle(reserveId, { refund = false, at }: SettleOptions = {}) {
    const t = Number(at) || clock()
    rollDay(t)
    const idx = state.inFlight.findIndex((x) => x.reserveId === String(reserveId ?? ''))
    if (idx < 0) return { ok: false, reason: 'settled', detail: 'unknown-reserve' }
    state.inFlight.splice(idx, 1)
    if (!refund) {
      state.used += 1
      state.lastSettledAt = t
    }
    persist()
    return { ok: true, used: state.used, refund: Boolean(refund) }
  }

  function snapshot() {
    const lim = limits()
    return {
      room: scope,
      day: state.day,
      used: state.used,
      inFlight: state.inFlight.map((x) => ({ ...x })),
      remaining: Math.max(0, lim.dailyMax - (state.used + state.inFlight.length)),
      limits: lim,
      sourceLimits: JSON.parse(JSON.stringify(state.sourceLimits)),
      file: file(),
    }
  }

  const budget = {
    room: scope,
    kind: 'shared-budget',
    limits,
    setLimits,
    tryAcquire,
    settle,
    snapshot,
  }
  BUDGET_REGISTRY.set(regKey, budget)
  return budget
}

export function resetSharedBudgets() {
  BUDGET_REGISTRY.clear()
}
