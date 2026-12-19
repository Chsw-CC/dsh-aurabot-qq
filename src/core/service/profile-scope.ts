import { AsyncLocalStorage } from 'node:async_hooks'
import type { Target } from '../../types/core/target.ts'
import { targetOfRoom } from '../bot/room.ts'
import { profileFor, type RuntimeProfile } from '../config/runtime-profiles.ts'

type Scope = { target: Target; profile?: RuntimeProfile }
const current = new AsyncLocalStorage<Scope | undefined>()

export function runtimeScope() { return current.getStore() }

export function activeProfile(ref?: { platform: string; botId: string }) {
  const scope = current.getStore()
  if (!scope || (ref && (scope.target.platform !== ref.platform || scope.target.botId !== ref.botId))) return
  return scope.profile
}

// Capture at dispatch. Delayed host events and tool callbacks can run outside the original async chain.
export function bindProfile(cfg: { runtimeProfiles?: RuntimeProfile[] }, room: Target | string | null) {
  const target = typeof room === 'string' ? targetOfRoom(room) : room
  const active = current.getStore()
  const same = target && active && active.target.platform === target.platform &&
    active.target.botId === target.botId && active.target.type === target.type && active.target.id === target.id
  const scope = same ? active : target ? { target, profile: profileFor(cfg, target) } : undefined
  return <T>(fn: () => T): T => current.run(scope, fn)
}
