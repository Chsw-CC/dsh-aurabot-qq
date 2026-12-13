import { readTier, resolveConfig } from "./helpers.js";
import { DEFAULT_TIER, KNOWN_STATES } from "./constants.js";
export function createStatus(deps) {
    const { getConfig, log, sources, currentMode, stats, items, saveLedger, getItem, ledgerArray, sweepExpired, trimLedger, stateOf, pickSource, effectiveActiveName, ensureOwnerFresh, } = deps;
    function statusOf(deliveryId) {
        try {
            ensureOwnerFresh();
            const it = getItem(deliveryId);
            if (!it)
                return {
                    deliveryId: deliveryId === null || deliveryId === undefined ? null : String(deliveryId),
                    state: 'unknown',
                };
            return {
                deliveryId: it.deliveryId,
                state: it.state,
                at: it.at,
                updatedAt: it.updatedAt,
                moduleId: it.moduleId,
                itemId: it.itemId,
                to: it.to,
                channel: it.channel,
                cause: it.cause,
                managed: it.managed !== false,
                ttl: it.ttl,
                dropReason: it.dropReason ?? null,
            };
        }
        catch (err) {
            stats.errors++;
            return { deliveryId: null, state: 'unknown' };
        }
    }
    function ledgerSnapshot() {
        try {
            ensureOwnerFresh();
            const dirty = sweepExpired();
            if (dirty)
                saveLedger();
            return ledgerArray().map((it) => ({ ...it }));
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] ledgerSnapshot 异常已收敛：${err && err.message ? err.message : err}`);
            return [];
        }
    }
    function status() {
        try {
            const cfg = resolveConfig(getConfig);
            const tier = readTier(cfg);
            ensureOwnerFresh(cfg);
            const picked = pickSource();
            const sourcesOut = {};
            for (const [name, p] of sources.entries()) {
                let reason = null;
                try {
                    const cur = p.stateReason !== null && p.stateReason !== undefined
                        ? String(p.stateReason).trim()
                        : '';
                    const last = p.lastReason !== null && p.lastReason !== undefined ? String(p.lastReason).trim() : '';
                    if (cur)
                        reason = cur;
                    else if (last)
                        reason = typeof p.reasonText === 'function' ? String(p.reasonText(last) || last) : last;
                }
                catch (err) {
                    stats.errors++;
                    log(`[outbound-policy] 策略源「${name}」取原因文本出错：${err && err.message ? err.message : err}`);
                }
                sourcesOut[name] = { state: stateOf(p), reason };
            }
            if (sweepExpired())
                saveLedger();
            if (trimLedger())
                saveLedger();
            const byState = {};
            for (const s of KNOWN_STATES)
                byState[s] = 0;
            for (const it of items.values()) {
                byState[it.state] = (byState[it.state] || 0) + 1;
            }
            let pending = 0;
            for (const it of items.values())
                if (it.state === 'pending')
                    pending++;
            const managed = tier !== 'pass' && Boolean(picked.policy) && Boolean(picked.ready);
            return {
                tier,
                activePolicy: effectiveActiveName(),
                activeMode: currentMode(),
                sources: sourcesOut,
                managed,
                stats: { ...stats },
                ledger: { pending, byState },
            };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] status 异常已收敛：${err && err.message ? err.message : err}`);
            return {
                tier: DEFAULT_TIER,
                activePolicy: null,
                activeMode: currentMode(),
                sources: {},
                managed: false,
                stats: { ...stats },
                ledger: { pending: 0, byState: {} },
            };
        }
    }
    return { statusOf, ledgerSnapshot, status };
}
