import { isOn } from "../../../core/config/state/switch.js";
import { isOwnerRoom } from "../../../core/config/owners.js";
import { join } from 'node:path';
import { inHourWindow, nextWindowStart } from "../../../core/support/time/time-window.js";
import { clampInt, clockOf, isPlainObject, localDateKey, makeReserveId, normalizeOutcome, readJsonFile, resolveDir, unlimitedIfZero, writeJsonFile, REASONS, REASON_TEXT, OUTCOMES, VERSION, MINUTE, } from "./helpers.js";
import { createSharedBudget } from "./budget.js";
function normalizePurposePolicyState(raw, at) {
    const src = isPlainObject(raw) ? raw : {};
    const s = {
        version: VERSION,
        day: typeof src.day === 'string' ? src.day : localDateKey(at),
        attemptCount: clampInt(src.attemptCount, 0, 0, 99999),
        speechCount: clampInt(src.speechCount, 0, 0, 99999),
        nextFireAt: Number(src.nextFireAt) || 0,
        lastAttemptAt: Number(src.lastAttemptAt) || 0,
        lastSpeakAt: Number(src.lastSpeakAt) || 0,
        lastOutcome: String(src.lastOutcome ?? '').slice(0, 24),
        goalId: String(src.goalId ?? '').slice(0, 24),
    };
    ensurePurposePolicyDay(s, at);
    return s;
}
function ensurePurposePolicyDay(s, at) {
    const day = localDateKey(at);
    if (s.day !== day) {
        s.day = day;
        s.attemptCount = 0;
        s.speechCount = 0;
    }
    return s;
}
export function createPurposePolicy({ getConfig, engine, state, now, dataDir, log, room, budget: injectedBudget, } = {}) {
    const name = 'purpose';
    const clock = clockOf(now);
    const dir = resolveDir(dataDir, room);
    const stateFile = () => (dir ? join(dir, 'purpose-policy.json') : '');
    const cfgOf = () => {
        const cfg = typeof getConfig === 'function' ? getConfig() : null;
        return isPlainObject(cfg) ? cfg : {};
    };
    const engineState = () => {
        try {
            const raw = typeof state === 'function' ? state() : state;
            return isPlainObject(raw) ? raw : null;
        }
        catch {
            return null;
        }
    };
    const engineStateThrows = () => {
        if (typeof state !== 'function')
            return false;
        try {
            state();
            return false;
        }
        catch {
            return true;
        }
    };
    const t0 = clock();
    let cache = null;
    function load(at = t0) {
        if (cache)
            return cache;
        const raw = stateFile() ? readJsonFile(stateFile(), null) : null;
        const s = normalizePurposePolicyState(raw, at);
        if (!raw) {
            const es = engineState();
            if (es) {
                s.attemptCount = Math.max(s.attemptCount, clampInt(es.countToday, 0, 0, 99999));
                s.nextFireAt = Math.max(s.nextFireAt, Number(es.nextFireAt) || 0);
                s.lastAttemptAt = Math.max(s.lastAttemptAt, Number(es.lastAttemptAt) || 0);
            }
        }
        cache = s;
        return s;
    }
    const persist = () => {
        const f = stateFile();
        if (f && cache)
            writeJsonFile(f, cache, log);
    };
    const pending = new Map();
    let lastReason = null;
    let lastDetail = null;
    const budget = injectedBudget || createSharedBudget({ room, dataDir, now: clock, log });
    function enabled() {
        const cfg = cfgOf();
        return isOn(cfg) && isOn(cfg.ext?.purpose);
    }
    function gateConf() {
        const cfg = cfgOf();
        const ext = (cfg.ext && cfg.ext.purpose) || {};
        const su = cfg.speakUp || {};
        const awakeFrom = clampInt(ext.awakeFrom ?? su.awakeFrom, 8, 0, 24);
        const awakeTo = clampInt(ext.awakeTo ?? su.awakeTo, 23, 0, 24);
        const attemptMaxRaw = clampInt(ext.maxPerDay ?? su.maxPerDay, 4, 0, 24);
        const attemptMax = unlimitedIfZero(attemptMaxRaw);
        const speechMax = unlimitedIfZero(clampInt(ext.speechMaxPerDay ?? attemptMaxRaw, attemptMaxRaw, 0, 24));
        const gapMinMin = clampInt(ext.minIntervalMinutes ?? su.minIntervalMinutes, 90, 5, 2880);
        const gapMaxMin = Math.max(gapMinMin, clampInt(ext.maxIntervalMinutes ?? su.maxIntervalMinutes, 240, 5, 2880));
        return {
            awakeFrom,
            awakeTo,
            attemptMax,
            speechMax,
            gapMinMs: gapMinMin * MINUTE,
            gapMaxMs: gapMaxMin * MINUTE,
        };
    }
    function mapEngineReason(reason) {
        const r = String(reason ?? '');
        if (r === 'quiet' || r === 'disabled' || r === 'paused' || r === 'owner-not-allowed')
            return 'quiet';
        if (r === 'daily-max' || r === 'budget')
            return 'budget';
        if (r === 'busy')
            return 'busy';
        if (r === 'waiting' || r === 'owner-active' || r === 'not-friend')
            return 'cooldown';
        return 'error';
    }
    function evaluate({ at } = {}, role = 'speak') {
        const t = Number(at) || clock();
        if (engineStateThrows())
            return { ok: false, reason: 'error', detail: 'state-provider' };
        if (!enabled())
            return { ok: false, reason: 'quiet', detail: 'disabled' };
        if (role !== 'review' && typeof engine?.evaluateTick === 'function') {
            try {
                const cfg = cfgOf();
                const res = engine.evaluateTick({
                    now: t,
                    config: (cfg.ext && cfg.ext.purpose) || {},
                    state: engineState() || load(t),
                    env: typeof engine.env === 'function' ? engine.env() || {} : engine.env || {},
                });
                if (res && (res.action === 'run' || res.action === 'allow'))
                    return { ok: true, via: 'engine' };
                return {
                    ok: false,
                    reason: mapEngineReason(res?.reason),
                    detail: `engine:${res?.reason ?? 'unknown'}`,
                    nextAt: res?.nextFireAt,
                };
            }
            catch {
                return { ok: false, reason: 'error', detail: 'engine-tick' };
            }
        }
        const conf = gateConf();
        const s = load(t);
        ensurePurposePolicyDay(s, t);
        if (role === 'review') {
            if (pending.size > 0)
                return { ok: false, reason: 'busy', detail: 'in-flight' };
            return { ok: true };
        }
        if (!inHourWindow(t, conf.awakeFrom, conf.awakeTo))
            return { ok: false, reason: 'quiet', detail: 'asleep' };
        if (s.attemptCount >= conf.attemptMax)
            return { ok: false, reason: 'budget', detail: 'attempt-budget' };
        if (s.speechCount + pending.size >= conf.speechMax)
            return { ok: false, reason: 'budget', detail: 'speech-budget' };
        if (pending.size > 0)
            return { ok: false, reason: 'busy', detail: 'in-flight' };
        return { ok: true };
    }
    function planNext(at) {
        const cfg = cfgOf();
        if (typeof engine?.planNextFire === 'function') {
            try {
                const s = load(at);
                const n = Number(engine.planNextFire({
                    now: at,
                    config: (cfg.ext && cfg.ext.purpose) || {},
                    lastRunAt: at,
                    countToday: s.attemptCount,
                }));
                if (Number.isFinite(n) && n > at)
                    return n;
            }
            catch { }
        }
        const conf = gateConf();
        let next = at + conf.gapMinMs + Math.random() * (conf.gapMaxMs - conf.gapMinMs);
        if (!inHourWindow(next, conf.awakeFrom, conf.awakeTo))
            next = nextWindowStart(next, conf.awakeFrom);
        return Math.round(next);
    }
    function syncLimits() {
        const conf = gateConf();
        const sharedDailyMax = cfgOf().ext?.outboundPolicy?.sharedDailyMax;
        budget.setLimits({
            source: name,
            dailyMax: Number.isFinite(conf.speechMax) ? conf.speechMax : 0,
            minGapMs: 0,
            sharedDailyMax,
        });
    }
    function stateOf() {
        try {
            if (engineStateThrows())
                return 'error';
            if (!enabled())
                return 'configured';
            if (pending.size > 0)
                return 'running';
            return 'ready';
        }
        catch {
            return 'error';
        }
    }
    function deny(reason, detail, nextAt) {
        lastReason = reason || null;
        lastDetail = detail || null;
        return { ok: false, reason, detail, nextAt, name };
    }
    function scopeOf(to) {
        const target = String(to ?? '').trim();
        if (!target)
            return { managed: true };
        if (isOwnerRoom(cfgOf(), target))
            return { managed: true };
        return { managed: false, reason: 'out-of-scope' };
    }
    function reserve({ to, sourceModule, itemId, at } = {}) {
        const t = Number(at) || clock();
        const scope = scopeOf(to);
        if (!scope.managed)
            return deny(scope.reason);
        let gate;
        try {
            gate = evaluate({ at: t });
        }
        catch (error) {
            log?.warn?.(`purpose 策略判定异常：${error?.message || error}`);
            return deny('error');
        }
        if (!gate.ok)
            return deny(gate.reason, gate.detail, gate.nextAt);
        const reserveId = makeReserveId(name, t);
        pending.set(reserveId, { at: t, to, itemId, sourceModule });
        syncLimits();
        const shared = budget.tryAcquire({ reserveId, source: name, at: t });
        if (!shared.ok) {
            pending.delete(reserveId);
            return deny(shared.reason, shared.detail);
        }
        const s = load(t);
        ensurePurposePolicyDay(s, t);
        s.lastOutcome = 'pending';
        persist();
        return { ok: true, reserveId, name, at: t };
    }
    function commit(reserveId, { deliveryId, outcome } = {}, role = 'speak') {
        const rid = String(reserveId ?? '');
        if (!pending.has(rid))
            return { ok: false, reason: 'settled', name };
        const oc = normalizeOutcome(outcome);
        const t = clock();
        pending.delete(rid);
        const s = load(t);
        ensurePurposePolicyDay(s, t);
        if (role === 'review') {
            const shared = budget.settle(rid, { refund: true, at: t });
            s.lastOutcome = 'review-done';
            persist();
            return {
                ok: true,
                name,
                outcome: oc,
                deliveryId: deliveryId ?? null,
                refund: true,
                review: true,
                shared,
            };
        }
        const refund = oc === 'failed';
        const shared = budget.settle(rid, { refund, at: t });
        if (refund) {
            s.lastOutcome = 'failed';
        }
        else {
            s.speechCount += 1;
            s.lastSpeakAt = t;
            s.lastOutcome = oc;
            s.nextFireAt = planNext(t);
        }
        persist();
        return {
            ok: true,
            name,
            outcome: oc,
            deliveryId: deliveryId ?? null,
            refund,
            speechCount: s.speechCount,
            nextFireAt: s.nextFireAt,
            shared,
        };
    }
    function release(reserveId, { reason } = {}) {
        const rid = String(reserveId ?? '');
        if (!pending.has(rid))
            return { ok: false, reason: 'settled', name };
        pending.delete(rid);
        const t = clock();
        const shared = budget.settle(rid, { refund: true, at: t });
        const s = load(t);
        ensurePurposePolicyDay(s, t);
        s.lastOutcome = 'released';
        persist();
        return { ok: true, name, released: true, reason: String(reason ?? '').slice(0, 80), shared };
    }
    function noteAttempt({ at, planned, text } = {}) {
        const t = Number(at) || clock();
        const s = load(t);
        ensurePurposePolicyDay(s, t);
        s.attemptCount += 1;
        s.lastAttemptAt = t;
        persist();
        const es = engineState();
        if (es && typeof engine?.markPurposeDelivered === 'function') {
            try {
                engine.markPurposeDelivered(es, { now: t, planned: planned || (text ? { text } : null) });
            }
            catch { }
        }
        return { ok: true, name, attemptCount: s.attemptCount, day: s.day };
    }
    function snapshot() {
        const s = load(clock());
        const conf = gateConf();
        return {
            name,
            room,
            state: stateOf(),
            day: s.day,
            attemptCount: s.attemptCount,
            attemptMax: Number.isFinite(conf.attemptMax) ? conf.attemptMax : 0,
            speechCount: s.speechCount,
            speechMax: Number.isFinite(conf.speechMax) ? conf.speechMax : 0,
            nextFireAt: s.nextFireAt,
            lastOutcome: s.lastOutcome,
            pending: [...pending.keys()],
            budget: budget.snapshot(),
            file: stateFile(),
        };
    }
    function reserveReview({ to, itemId, at } = {}) {
        const t = Number(at) || clock();
        const scope = scopeOf(to);
        if (!scope.managed)
            return { ok: false, reason: 'quiet', detail: 'out-of-scope', name };
        let gate;
        try {
            gate = evaluate({ at: t }, 'review');
        }
        catch (error) {
            log?.warn?.(`purpose 审查判定异常：${error?.message || error}`);
            return { ok: false, reason: 'error', name };
        }
        if (!gate.ok)
            return { ...deny(gate.reason, gate.detail, gate.nextAt) };
        const reserveId = makeReserveId(name, t);
        pending.set(reserveId, { at: t, to, itemId, sourceModule: 'review' });
        return { ok: true, reserveId, name, at: t, role: 'review' };
    }
    return {
        name,
        kind: 'policy',
        state: stateOf,
        ready: () => stateOf() === 'ready',
        reserve,
        reserveReview,
        commit,
        release,
        evaluate,
        noteAttempt,
        planNext,
        snapshot,
        get lastReason() {
            return lastReason;
        },
        get stateReason() {
            return lastReason ? REASON_TEXT[lastReason] || `未知原因（${lastReason}）` : null;
        },
        reasonText: (reason) => REASON_TEXT[reason] || `未知原因（${reason}）`,
        reasons: () => [...REASONS],
        paths: () => ({ state: stateFile(), budget: budget.snapshot().file }),
        budget,
    };
}
