export const DEFAULT_AFFINITY = 60
export const AFFINITY_MIN = -100
export const AFFINITY_MAX = 100
export const AFFINITY_HISTORY_LIMIT = 100

export interface AffinityEvent {
  at: number
  delta: number
  rawDelta: number
  from: number
  to: number
  reason: string
  chatId?: string
}

export interface AffinityRecord {
  score: number
  label: string
  events: AffinityEvent[]
}

export function clampAffinity(value: unknown, fallback = DEFAULT_AFFINITY): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, n))
  return Math.round(clamped * 10) / 10
}

export function asymptoticFactor(absScore: number): number {
  const abs = Math.max(0, Math.min(100, Number(absScore) || 0))
  if (abs <= 70) return 1
  if (abs < 90) return 1 - 0.75 * ((abs - 70) / 20)
  return 0.25 * Math.pow(Math.max(0, (100 - abs) / 10), 1.6)
}

export function applyAffinityDelta(
  currentScore: number,
  rawDelta: number,
): {
  from: number
  to: number
  delta: number
  rawDelta: number
} {
  const from = clampAffinity(currentScore)
  const raw = Number(rawDelta)
  if (!Number.isFinite(raw) || raw === 0) {
    return { from, to: from, delta: 0, rawDelta: 0 }
  }
  const sign = raw > 0 ? 1 : -1
  let remaining = Math.abs(raw)
  let score = from
  while (remaining > 1e-6) {
    const step = Math.min(1, remaining)
    remaining -= step
    const pushingOutward = (sign > 0 && score >= 0) || (sign < 0 && score <= 0)
    const factor = pushingOutward ? asymptoticFactor(Math.abs(score)) : 1
    score = Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, score + sign * step * factor))
  }
  const to = clampAffinity(score)
  const delta = Math.round((to - from) * 10) / 10
  return { from, to, delta, rawDelta: Math.round(raw * 10) / 10 }
}

export function affinityLabel(score: unknown): string {
  const s = clampAffinity(score)
  if (s >= 90) return '挚爱'
  if (s >= 75) return '亲近'
  if (s >= 55) return '友善'
  if (s >= 30) return '熟识'
  if (s >= 0) return '冷淡'
  if (s >= -30) return '反感'
  if (s >= -70) return '讨厌'
  if (s >= -90) return '厌恶'
  return '极度排斥'
}

export function normalizeAffinity(profile?: Record<string, any> | null): AffinityRecord {
  const score = clampAffinity(profile?.affinity, DEFAULT_AFFINITY)
  const events = Array.isArray(profile?.affinityEvents)
    ? profile.affinityEvents
        .filter((e: any) => e && typeof e === 'object' && Number.isFinite(Number(e.to)))
        .slice(-AFFINITY_HISTORY_LIMIT)
    : []
  return { score, label: affinityLabel(score), events }
}
