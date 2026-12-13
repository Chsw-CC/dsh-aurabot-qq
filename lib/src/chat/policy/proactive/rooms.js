import { roomKey, targetOfRoom } from "../../../core/bot/room.js";
import { isOwnerRoom } from "../../../core/config/owners.js";
import { isOn } from "../../../core/config/state/switch.js";
import { createPurposePolicy, } from "./purpose.js";
export function createRoomPolicies({ getConfig, getEngine, dataDir, log }) {
    const rooms = new Map();
    const pending = new Map();
    let latest;
    function reserve(ask, review = false) {
        const target = targetOfRoom(ask.to);
        if (!target || !isOwnerRoom(getConfig(), ask.to))
            return { ok: false, reason: 'out-of-scope' };
        const room = roomKey(target);
        let policy = rooms.get(room);
        if (!policy) {
            policy = createPurposePolicy({
                getConfig,
                room,
                dataDir,
                log,
                state: () => getEngine()?.state?.(target),
            });
            rooms.set(room, policy);
        }
        latest = policy;
        const result = review ? policy.reserveReview(ask) : policy.reserve(ask);
        if ('reserveId' in result && result.reserveId)
            pending.set(result.reserveId, policy);
        return result;
    }
    function state() {
        const cfg = getConfig();
        return getEngine() && isOn(cfg) && isOn(cfg.ext?.purpose) ? 'ready' : 'configured';
    }
    return {
        name: 'purpose',
        state,
        ready: () => state() === 'ready',
        get stateReason() {
            return latest?.stateReason;
        },
        reserve,
        reserveReview: (ask) => reserve(ask, true),
        holds: (id) => pending.has(id),
        commit(id, options, role) {
            const policy = pending.get(id);
            pending.delete(id);
            return policy?.commit(id, options, role) ?? { ok: false, reason: 'settled' };
        },
        release(id, options) {
            const policy = pending.get(id);
            pending.delete(id);
            return policy?.release(id, options) ?? { ok: false, reason: 'settled' };
        },
    };
}
