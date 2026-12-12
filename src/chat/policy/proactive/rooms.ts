import { roomKey, targetOfRoom } from '../../../core/bot/room.ts'
import { isOwnerRoom } from '../../../core/config/owners.ts'
import { isOn } from '../../../core/config/state/switch.ts'
import {
  createPurposePolicy,
  type CommitOptions,
  type ReserveOptions,
  type ReleaseOptions,
} from './purpose.ts'

export function createRoomPolicies({ getConfig, getEngine, dataDir, log }) {
  type Policy = ReturnType<typeof createPurposePolicy>
  const rooms = new Map<string, Policy>()
  const pending = new Map<string, Policy>()
  let latest: Policy | undefined

  function reserve(ask: ReserveOptions, review = false) {
    const target = targetOfRoom(ask.to)
    if (!target || !isOwnerRoom(getConfig(), ask.to)) return { ok: false, reason: 'out-of-scope' }
    const room = roomKey(target)
    let policy = rooms.get(room)
    if (!policy) {
      policy = createPurposePolicy({
        getConfig,
        room,
        dataDir,
        log,
        state: () => getEngine()?.state?.(target),
      })
      rooms.set(room, policy)
    }
    latest = policy
    const result = review ? policy.reserveReview(ask) : policy.reserve(ask)
    if ('reserveId' in result && result.reserveId) pending.set(result.reserveId, policy)
    return result
  }

  function state() {
    const cfg = getConfig()
    return getEngine() && isOn(cfg) && isOn(cfg.ext?.purpose) ? 'ready' : 'configured'
  }

  return {
    name: 'purpose',
    state,
    ready: () => state() === 'ready',
    get stateReason() {
      return latest?.stateReason
    },
    reserve,
    reserveReview: (ask: ReserveOptions) => reserve(ask, true),
    holds: (id: string) => pending.has(id),
    commit(id: string, options: CommitOptions, role?: string) {
      const policy = pending.get(id)
      pending.delete(id)
      return policy?.commit(id, options, role) ?? { ok: false, reason: 'settled' }
    },
    release(id: string, options: ReleaseOptions) {
      const policy = pending.get(id)
      pending.delete(id)
      return policy?.release(id, options) ?? { ok: false, reason: 'settled' }
    },
  }
}
