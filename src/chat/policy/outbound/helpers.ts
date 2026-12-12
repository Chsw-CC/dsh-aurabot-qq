import { isOwnerRoom, ownersOf } from '../../../core/config/owners.ts'

import { roomOf } from '../../../core/bot/room.ts'
import { CAUSES, DEFAULT_TIER, TIERS } from './constants.ts'

export interface LedgerItem {
  deliveryId: string
  state: string
  key?: string
  at?: number
  ttl?: number
  updatedAt?: number
  moduleId?: string
  policySource?: string
  dropReason?: string
  failReason?: string
  [extra: string]: unknown
}

export interface Cause {
  kind: string
  raw: Record<string, any> | null
}

export interface OutboundStats {
  admitted: number
  allowed: number
  denied: number
  deferred: number
  passThrough: number
  committed: number
  released: number
  submitted: number
  errors: number
}

export function resolveConfig(getConfig: unknown): Record<string, any> {
  try {
    if (typeof getConfig === 'function') return getConfig() || {}
    return (getConfig as Record<string, any>) || {}
  } catch {
    return {}
  }
}

export function readTier(cfg: Record<string, any>): string {
  const c = cfg || {}
  const raw =
    (c.outboundPolicy && c.outboundPolicy.tier) ??
    (c.ext && c.ext.outboundPolicy && c.ext.outboundPolicy.tier)
  const tier = String(raw ?? DEFAULT_TIER)
    .trim()
    .toLowerCase()
  return TIERS.includes(tier) ? tier : DEFAULT_TIER
}

export function ownerSignature(cfg: Record<string, any>): string {
  return JSON.stringify(
    ownersOf(cfg || {})
      .map((row) => JSON.stringify([row.platform, row.botId ?? '', row.userId]))
      .sort(),
  )
}

export function normalizeTarget(to: unknown): string {
  if (to === null || to === undefined) return ''
  const s = String(to).trim()
  const m = /^(private|group|channel)\s*:\s*([^#]*?)\s*(#.*)?$/i.exec(s)
  return m ? `${m[1].toLowerCase()}:${m[2]}${m[3] ?? ''}` : s
}

export const channelOf = (to: unknown): string => roomOf(normalizeTarget(to))?.platform ?? ''

export function idempotentKey(
  moduleId: unknown,
  itemId: unknown,
  to: unknown,
  channel: unknown,
): string {
  return [moduleId, itemId, to, channel].map((x) => String(x ?? '')).join('|')
}

export function textBytes(text: unknown): number {
  if (text === null || text === undefined) return 0
  return Buffer.byteLength(String(text), 'utf8')
}

let seq = 0

export function makeId(prefix: string, at?: number): string {
  seq = (seq + 1) % 1e9
  const stamp = Number.isFinite(at) ? Math.floor(at as number) : Date.now()
  return `${prefix}_${stamp.toString(36)}_${seq.toString(36)}`
}

export function normalizeCause(cause: unknown): Cause {
  if (!cause || typeof cause !== 'object') return { kind: 'background', raw: null }
  const source = cause as { kind?: unknown }
  const kindRaw = typeof source.kind === 'string' ? source.kind.trim().toLowerCase() : ''
  const kind = CAUSES.includes(kindRaw) ? kindRaw : 'background'
  return { kind, raw: cause }
}

export function isGovernedTarget(to: unknown, cfg: Record<string, any>): boolean {
  return isOwnerRoom(cfg || {}, normalizeTarget(to))
}
