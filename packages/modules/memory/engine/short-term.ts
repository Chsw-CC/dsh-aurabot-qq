import { roomId, isPrivateRoom } from '../../../../src/core/bot/room.ts'

export function createShortTerm({ getConfig, load, remembers }) {
  const shortTermFresh = (state, now = Date.now()) =>
    Boolean(
      state?.text &&
        Number(state.through) > 0 &&
        now - Number(state.through) <= (getConfig().memory.shortTermHours ?? 2) * 3600_000,
    )
  function shortTermOf(room, state = load()) {
    const cfg = getConfig().memory
    if (!cfg.enabled || cfg.shortTerm === false || !isPrivateRoom(room) || !remembers(roomId(room)))
      return null
    const term = state.shortTerm?.[room]
    return shortTermFresh(term) ? term : null
  }
  return { shortTermFresh, shortTermOf }
}
