import { AsyncLocalStorage } from 'node:async_hooks'
import type { Target } from '../../types/core/target.ts'
import { targetOfRoom } from '../bot/room.ts'
import { profileFor, profilePlatform, type EffectiveProfile, type RuntimeProfile } from '../config/runtime-profiles.ts'

type Scope = { target: Target; profile?: EffectiveProfile }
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

// 面板试听没有聊天事件，按所选方案继承配置，不借用其他群的上下文。
export function withProfilePreview<T>(profile: RuntimeProfile, fn: (target: Target) => T): T {
  const first = profile.bindings[0]
  const single = first && profile.bindings.every(
    b => b.platform === first.platform && b.botId === first.botId,
  )
  const target: Target = {
    platform: single ? first.platform : profilePlatform,
    botId: single ? first.botId : profile.id,
    type: 'private',
    id: '',
  }
  return current.run({ target, profile }, () => fn(target))
}
