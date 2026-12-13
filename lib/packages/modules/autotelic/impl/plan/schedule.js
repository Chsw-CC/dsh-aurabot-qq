import { readJson, writeJson } from "../../../../../src/core/store/index.js";
import { quietWindowOf } from "../../../../../src/core/support/time/time-window.js";
import { inQuietHours, quietEndAfter, nextDayStartAfter, bestReplyHourShift, } from "../../../../../src/core/support/time/clock.js";
const MINUTE = 60_000;
const defaultRandom = Math.random;
const clampInt = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
export function scheduleConfig(s = {}) {
    return {
        enabled: s.enabled !== false,
        awakeFrom: clampInt(s.awakeFrom, 8, 0, 24),
        awakeTo: clampInt(s.awakeTo, 23, 0, 24),
        minIntervalMinutes: clampInt(s.minIntervalMinutes, 90, 5, 2880),
        maxIntervalMinutes: clampInt(s.maxIntervalMinutes, 240, 5, 2880),
        maxPerDay: clampInt(s.maxPerDay, 3, 0, 20),
        igniteCooldownMinutes: clampInt(s.igniteCooldownMinutes, 45, 1, 720),
    };
}
export function quietOf(cfg) {
    return quietWindowOf(cfg.awakeFrom, cfg.awakeTo);
}
export function computeNextFire({ now, cfg, lastRunAt = 0, countToday = 0, replyHours = [], random = defaultRandom, } = {}) {
    const quiet = quietOf(cfg);
    const qcfg = { quietStart: quiet.quietStart, quietEnd: quiet.quietEnd };
    const minMs = cfg.minIntervalMinutes * MINUTE;
    const maxMs = Math.max(minMs, cfg.maxIntervalMinutes * MINUTE);
    let at;
    if (cfg.maxPerDay > 0 && countToday >= cfg.maxPerDay) {
        at = nextDayStartAfter(now, qcfg);
    }
    else if (lastRunAt > 0) {
        at = lastRunAt + Math.round(minMs + random() * (maxMs - minMs));
        if (at < now + 2 * MINUTE)
            at = now + 2 * MINUTE;
    }
    else {
        at = now + Math.max(MINUTE, minMs / 2);
    }
    const shift = bestReplyHourShift(at, replyHours);
    if (shift > 0)
        at += shift;
    if (inQuietHours(at, qcfg))
        at = quietEndAfter(at, qcfg) + Math.round(random() * 20 * MINUTE);
    return at;
}
export function createSchedule({ settings, file = '', run, now = () => Date.now(), random = defaultRandom, hooks = {}, } = {}) {
    let inFlight = false;
    let lastIgniteAt = 0;
    let state = null;
    const fileOf = () => (typeof file === 'function' ? file() : file);
    const dayKeyOf = (t) => new Date(t).toDateString();
    function load(nowMs = now()) {
        const f = fileOf();
        if (!f) {
            if (!state)
                state = {};
        }
        else {
            const raw = readJson(f, null);
            state = raw && typeof raw === 'object' ? raw : {};
        }
        if (state.day !== dayKeyOf(nowMs)) {
            state.day = dayKeyOf(nowMs);
            state.countToday = 0;
        }
        state.lastRunAt = Number(state.lastRunAt) || 0;
        state.nextFireAt = Number(state.nextFireAt) || 0;
        state.countToday = Number(state.countToday) || 0;
        state.replyHours =
            Array.isArray(state.replyHours) && state.replyHours.length === 24
                ? state.replyHours
                : new Array(24).fill(0);
        state.replyHoursSeen = Array.isArray(state.replyHoursSeen) ? state.replyHoursSeen : [];
        return state;
    }
    const save = () => {
        const f = fileOf();
        if (f) {
            try {
                writeJson(f, state);
            }
            catch (e) {
                hooks.onError?.(e);
            }
        }
    };
    function recordReply(at, id = '') {
        load();
        const t = Number(at) || 0;
        if (!t || t > now())
            return;
        const key = String(id) || `t:${t}`;
        const seen = new Set(state.replyHoursSeen.map(String));
        if (seen.has(key))
            return;
        seen.add(key);
        state.replyHoursSeen = [...seen].slice(-200);
        state.replyHours[new Date(t).getHours()] += 1;
        save();
    }
    async function perform(reason, meta = {}, nowMs = now()) {
        if (inFlight)
            return { outcome: 'skipped-busy', reason };
        load(nowMs);
        inFlight = true;
        const startedAt = nowMs;
        try {
            const result = await run(reason, { scheduled: Boolean(meta.scheduled), startedAt, ...meta });
            state.lastRunAt = startedAt;
            state.nextFireAt = 0;
            if (!['skipped-no-observation', 'skipped-unchanged'].includes(result?.outcome))
                state.countToday += 1;
            const tail = result && typeof result === 'object'
                ? String(result.outcome || (result.why ? `silent/${result.why}` : '') || '')
                : '';
            state.lastOutcome = `${meta.scheduled ? 'tick' : reason}${tail ? `→${tail}` : ''}`;
            state.lastSkip = null;
            save();
            if (meta.scheduled)
                state.nextFireAt = computeNextFire({
                    now: nowMs,
                    cfg: scheduleConfig(settings()),
                    lastRunAt: state.lastRunAt,
                    countToday: state.countToday,
                    replyHours: state.replyHours,
                    random,
                });
            save();
            return { outcome: 'run', result, reason };
        }
        catch (error) {
            state.lastOutcome = 'failed';
            state.lastSkip = { at: now(), reason: String(error?.message || error).slice(0, 120) };
            save();
            hooks.onError?.(error);
            return { outcome: 'failed', error, reason };
        }
        finally {
            inFlight = false;
        }
    }
    async function tick(nowMs = now()) {
        const cfg = scheduleConfig(settings());
        load(nowMs);
        if (!cfg.enabled)
            return { action: 'wait', reason: 'disabled' };
        const quiet = quietOf(cfg);
        const qcfg = { quietStart: quiet.quietStart, quietEnd: quiet.quietEnd };
        if (inQuietHours(nowMs, qcfg))
            return { action: 'wait', reason: 'quiet', nextFireAt: quietEndAfter(nowMs, qcfg) };
        if (cfg.maxPerDay > 0 && state.countToday >= cfg.maxPerDay) {
            return { action: 'wait', reason: 'daily-max', nextFireAt: nextDayStartAfter(nowMs, qcfg) };
        }
        if (!state.nextFireAt) {
            state.nextFireAt = computeNextFire({
                now: nowMs,
                cfg,
                lastRunAt: state.lastRunAt,
                countToday: state.countToday,
                replyHours: state.replyHours,
                random,
            });
            save();
        }
        if (nowMs < state.nextFireAt)
            return { action: 'wait', reason: 'waiting', nextFireAt: state.nextFireAt };
        if (inFlight)
            return { action: 'skipped-busy', reason: 'in-flight' };
        const r = await perform(`定时回味`, { scheduled: true }, nowMs);
        return { action: r.outcome === 'run' ? 'run' : r.outcome, reason: 'due', ...r };
    }
    async function fire(reason = '手动', nowMs = now()) {
        const cfg = scheduleConfig(settings());
        if (!cfg.enabled)
            return { outcome: 'skipped-disabled', reason };
        const quiet = quietOf(cfg);
        const qcfg = { quietStart: quiet.quietStart, quietEnd: quiet.quietEnd };
        if (inQuietHours(nowMs, qcfg))
            return { outcome: 'skipped-quiet', reason };
        return perform(reason, { scheduled: false }, nowMs);
    }
    async function ignite(reason = '心念', nowMs = now()) {
        const cfg = scheduleConfig(settings());
        if (!cfg.enabled)
            return { outcome: 'skipped-disabled', reason };
        load(nowMs);
        if (cfg.maxPerDay > 0 && state.countToday >= cfg.maxPerDay)
            return { outcome: 'skipped-daily-max', reason };
        if (nowMs - lastIgniteAt < cfg.igniteCooldownMinutes * MINUTE) {
            return {
                outcome: 'skipped-ignite-cooldown',
                reason,
                retryAt: lastIgniteAt + cfg.igniteCooldownMinutes * MINUTE,
            };
        }
        const r = await fire(`点火:${reason}`, nowMs);
        if (r.outcome === 'run' || r.outcome === 'failed')
            lastIgniteAt = nowMs;
        return r;
    }
    function view(nowMs = now()) {
        load(nowMs);
        const cfg = scheduleConfig(settings());
        return {
            enabled: cfg.enabled,
            quiet: quietOf(cfg),
            inFlight,
            countToday: state.countToday,
            maxPerDay: cfg.maxPerDay,
            nextFireAt: state.nextFireAt,
            lastRunAt: state.lastRunAt,
            lastOutcome: state.lastOutcome || '',
            lastSkip: state.lastSkip || null,
            replyHours: state.replyHours,
        };
    }
    function dispose() { }
    return { tick, fire, ignite, recordReply, view, dispose, load, save };
}
