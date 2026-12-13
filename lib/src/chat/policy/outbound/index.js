import { createLedger } from "./ledger.js";
import { channelOf, idempotentKey, isGovernedTarget, makeId, normalizeCause, normalizeTarget, ownerSignature, readTier, resolveConfig, textBytes, } from "./helpers.js";
import { ACTIVE_MODES, LEDGER_TTL_MS, MAX_TEXT_BYTES, POLICY_READY_STATE, RESERVE_REASONS, } from "./constants.js";
import { createStatus } from "./status.js";
import { createDelivery } from "./delivery.js";
export function createOutboundPolicy(opts = {}) {
    const getConfig = opts.getConfig;
    const dataDir = opts.dataDir || null;
    const log = typeof opts.log === 'function' ? opts.log : () => { };
    const now = typeof opts.now === 'function' ? opts.now : Date.now;
    const hooks = opts.hooks || {};
    let deliverer = typeof opts.send === 'function' ? opts.send : null;
    const currentDeliverer = () => deliverer;
    const fsEnabled = hooks.fsSync !== false && Boolean(dataDir);
    const sources = new Map();
    let activeMode = 'auto';
    const currentMode = () => activeMode;
    const reservations = new Map();
    const settled = new Map();
    const stats = {
        admitted: 0,
        allowed: 0,
        denied: 0,
        deferred: 0,
        passThrough: 0,
        committed: 0,
        released: 0,
        submitted: 0,
        errors: 0,
    };
    let lastOwner = '';
    const ledger = createLedger({
        dataDir,
        log,
        now,
        fsEnabled,
        stats,
        onDiscard(item, reason) {
            if (item.reserveId)
                release(item.reserveId, { reason });
        },
    });
    const { items, saveLedger, getItem, ledgerArray, putItem, setState, sweepExpired, trimLedger, dropPending, supersede, } = ledger;
    function stateOf(policy) {
        try {
            const s = typeof policy.state === 'function' ? policy.state() : policy.state;
            const v = String(s || '').trim();
            return ['configured', 'running', 'ready', 'error'].includes(v) ? v : 'error';
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] 策略源 state() 抛错，按 error 处理：${err && err.message ? err.message : err}`);
            return 'error';
        }
    }
    function isReady(policy, state) {
        const s = state ?? stateOf(policy);
        if (s !== POLICY_READY_STATE)
            return false;
        try {
            if (typeof policy.ready === 'function')
                return Boolean(policy.ready());
        }
        catch {
            return false;
        }
        return true;
    }
    function pickSource() {
        if (activeMode === 'auto') {
            for (const name of ['purpose']) {
                const p = sources.get(name);
                if (p && isReady(p))
                    return { name, policy: p, state: 'ready', ready: true };
            }
            for (const name of ['purpose']) {
                const p = sources.get(name);
                if (p)
                    return { name, policy: p, state: stateOf(p), ready: false };
            }
            return { name: null, policy: null, state: null, ready: false };
        }
        const p = sources.get(activeMode);
        if (!p)
            return { name: activeMode, policy: null, state: null, ready: false, missing: true };
        const st = stateOf(p);
        return { name: activeMode, policy: p, state: st, ready: isReady(p, st) };
    }
    function registerPolicySource(policy) {
        try {
            if (!policy || typeof policy !== 'object' || !policy.name) {
                stats.errors++;
                return { ok: false, reason: 'invalid-policy' };
            }
            const name = String(policy.name);
            sources.set(name, policy);
            return { ok: true, name };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] 注册策略源失败：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    function unregisterPolicySource(name) {
        try {
            const key = String(name ?? '');
            const had = sources.has(key);
            const dropped = dropPending((it) => it.moduleId === key || it.policySource === key, 'module-unloaded');
            sources.delete(key);
            if (dropped)
                saveLedger();
            return { ok: true, removed: had, dropped };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] 注销策略源失败：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    function setActivePolicy(mode) {
        try {
            let m = String(mode ?? '')
                .trim()
                .toLowerCase();
            if (!ACTIVE_MODES.includes(m))
                return { ok: false, reason: 'invalid-active' };
            activeMode = m;
            return { ok: true, activePolicy: activeMode };
        }
        catch (err) {
            stats.errors++;
            return { ok: false, reason: 'error' };
        }
    }
    function effectiveActiveName() {
        if (activeMode !== 'auto')
            return sources.has(activeMode) ? activeMode : null;
        const picked = pickSource();
        return picked.name && picked.ready ? picked.name : null;
    }
    function admit(ask = {}) {
        try {
            stats.admitted++;
            const at = Number.isFinite(ask.at) ? Number(ask.at) : now();
            const cfg = resolveConfig(getConfig);
            ensureOwnerFresh(cfg);
            const tier = readTier(cfg);
            const to = normalizeTarget(ask.to);
            const moduleId = String(ask.moduleId ?? '');
            const itemId = String(ask.itemId ?? '');
            const { kind: causeKind, raw: causeRaw } = normalizeCause(ask.cause);
            if (causeKind === 'delegation') {
                stats.allowed++;
                return { action: 'allow', reason: 'delegation', cause: causeKind, managed: false };
            }
            let cause = causeKind;
            if (cause === 'reply') {
                const chatId = causeRaw && causeRaw.chatId !== undefined ? normalizeTarget(causeRaw.chatId) : null;
                if (chatId !== null && chatId !== to)
                    cause = 'background';
            }
            if (!isGovernedTarget(to, cfg)) {
                stats.allowed++;
                stats.passThrough++;
                return { action: 'allow', reason: 'out-of-scope', cause, managed: false };
            }
            if (tier === 'pass') {
                stats.allowed++;
                stats.passThrough++;
                return { action: 'allow', reason: 'tier-pass', cause, managed: false };
            }
            const picked = pickSource();
            if (!picked.policy) {
                if (picked.missing) {
                    stats.denied++;
                    return { action: 'deny', reason: 'policy-error', cause, managed: false };
                }
                stats.allowed++;
                stats.passThrough++;
                return { action: 'allow', reason: 'no-policy-source', cause, managed: false };
            }
            if (!picked.ready) {
                stats.denied++;
                return { action: 'deny', reason: 'policy-error', cause, managed: true, policy: picked.name };
            }
            let reserved;
            try {
                reserved = picked.policy.reserve({ to, sourceModule: moduleId, itemId, at });
            }
            catch (err) {
                stats.errors++;
                log(`[outbound-policy] 策略源 reserve 抛错，按 policy-error 处理：${err && err.message ? err.message : err}`);
                stats.denied++;
                return { action: 'deny', reason: 'policy-error', cause, managed: true, policy: picked.name };
            }
            if (!reserved || reserved.ok !== true || !reserved.reserveId) {
                const rawReason = reserved && reserved.reason ? String(reserved.reason) : 'error';
                const reason = RESERVE_REASONS.includes(rawReason) ? rawReason : 'error';
                stats.denied++;
                return { action: 'deny', reason, cause, managed: true, policy: picked.name };
            }
            const reserveId = String(reserved.reserveId);
            if (tier === 'broker' && ask.allowDefer) {
                const deliveryId = makeId('dlv', at);
                const key = idempotentKey(moduleId, itemId, to, channelOf(to));
                supersede(key);
                putItem({
                    deliveryId,
                    moduleId,
                    itemId,
                    to,
                    channel: channelOf(to),
                    state: 'pending',
                    at,
                    updatedAt: at,
                    ttl: LEDGER_TTL_MS,
                    managed: true,
                    cause,
                    key,
                    reserveId,
                    policySource: picked.name,
                });
                reservations.set(reserveId, {
                    policyName: picked.name,
                    policy: picked.policy,
                    key,
                    deliveryId,
                });
                sweepExpired();
                trimLedger();
                saveLedger();
                stats.deferred++;
                return {
                    action: 'defer',
                    reason: 'tier-broker',
                    reserveId,
                    deliveryId,
                    cause,
                    managed: true,
                    policy: picked.name,
                };
            }
            const deliveryId = makeId('dlv', at);
            const key = idempotentKey(moduleId, itemId, to, channelOf(to));
            reservations.set(reserveId, {
                policyName: picked.name,
                policy: picked.policy,
                key,
                deliveryId,
                deferred: false,
            });
            stats.allowed++;
            return {
                action: 'allow',
                reserveId,
                deliveryId,
                cause,
                managed: true,
                policy: picked.name,
                tier,
            };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] admit 异常已收敛为 deny：${err && err.message ? err.message : err}`);
            return { action: 'deny', reason: 'error', cause: 'background', managed: false };
        }
    }
    function callCommit(p, reserveId, payload) {
        if (!p || typeof p.commit !== 'function')
            return { ok: false, reason: 'missing' };
        try {
            const r = p.commit(reserveId, payload);
            if (r && r.ok === false)
                return { ok: false, reason: String(r.reason || 'error') };
            return { ok: true };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] 策略源 commit 抛错：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    function callRelease(p, reserveId, payload) {
        if (!p || typeof p.release !== 'function')
            return { ok: false, reason: 'missing' };
        try {
            const r = p.release(reserveId, payload);
            if (r && r.ok === false)
                return { ok: false, reason: String(r.reason || 'error') };
            return { ok: true };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] 策略源 release 抛错：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    function commit(reserveId, payload = {}) {
        try {
            const id = String(reserveId ?? '');
            if (!id)
                return { ok: false, reason: 'invalid-reserve' };
            if (settled.has(id))
                return { ok: false, reason: 'settled' };
            const res = reservations.get(id);
            if (!res)
                return { ok: false, reason: 'unknown-reserve' };
            const outcomeRaw = String(payload && payload.outcome ? payload.outcome : 'sent').toLowerCase();
            const outcome = ['sent', 'queued', 'uncertain', 'failed'].includes(outcomeRaw)
                ? outcomeRaw
                : 'failed';
            const deliveryId = payload && payload.deliveryId ? String(payload.deliveryId) : res.deliveryId;
            const at = now();
            const item = getItem(deliveryId);
            if (item) {
                if (outcome === 'sent')
                    setState(item, 'sent');
                else if (outcome === 'queued')
                    setState(item, 'pending');
                else if (outcome === 'uncertain')
                    setState(item, 'uncertain');
                else
                    setState(item, 'failed', {
                        failReason: String((payload && payload.reason) || 'commit-failed'),
                    });
            }
            const policyRes = callCommit(res.policy, id, { deliveryId, outcome });
            reservations.delete(id);
            settled.set(id, { outcome, at });
            if (settled.size > 500) {
                const first = settled.keys().next();
                if (!first.done)
                    settled.delete(first.value);
            }
            stats.committed++;
            if (item)
                saveLedger();
            return { ok: true, outcome, deliveryId, policy: res.policyName, policyResult: policyRes };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] commit 异常已收敛：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    function release(reserveId, payload = {}) {
        try {
            const id = String(reserveId ?? '');
            if (!id)
                return { ok: false, reason: 'invalid-reserve' };
            if (settled.has(id))
                return { ok: false, reason: 'settled' };
            const res = reservations.get(id);
            if (!res)
                return { ok: false, reason: 'unknown-reserve' };
            const reason = String((payload && payload.reason) || 'released');
            const item = getItem(res.deliveryId);
            if (item && item.state === 'pending')
                setState(item, 'dropped', { dropReason: reason });
            const policyRes = callRelease(res.policy, id, { reason });
            reservations.delete(id);
            settled.set(id, { outcome: 'released', at: now() });
            stats.released++;
            if (item)
                saveLedger();
            return {
                ok: true,
                reason,
                deliveryId: res.deliveryId,
                policy: res.policyName,
                policyResult: policyRes,
            };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] release 异常已收敛：${err && err.message ? err.message : err}`);
            return { ok: false, reason: 'error' };
        }
    }
    async function submit(input = {}, opts = {}) {
        try {
            stats.submitted++;
            const at = Number.isFinite(input.at) ? Number(input.at) : now();
            const cfg = resolveConfig(getConfig);
            const tier = readTier(cfg);
            if (tier !== 'broker')
                return { deliveryId: null, state: 'unsupported' };
            ensureOwnerFresh(cfg);
            const moduleId = String(input.moduleId ?? '');
            const itemId = String(input.itemId ?? '');
            const to = normalizeTarget(input.to);
            const channel = String(input.channel ?? channelOf(to));
            const text = input.text === null || input.text === undefined ? '' : String(input.text);
            const link = input.link === null || input.link === undefined ? null : String(input.link);
            const managed = isGovernedTarget(to, cfg);
            if (textBytes(text) > MAX_TEXT_BYTES)
                return { deliveryId: null, state: 'too-large' };
            const key = idempotentKey(moduleId, itemId, to, channel);
            supersede(key);
            let reserveId;
            let policySource;
            let deliveryId;
            if (managed && opts.hostDelegate !== true) {
                const verdict = admit({
                    to,
                    moduleId,
                    origin: 'module',
                    cause: input.cause || { kind: 'background' },
                    itemId,
                    at,
                });
                if (verdict.action !== 'allow') {
                    return { deliveryId: null, state: 'dropped', reason: verdict.reason || 'denied' };
                }
                reserveId = verdict.reserveId;
                policySource = verdict.policy;
                deliveryId = verdict.deliveryId;
            }
            deliveryId ??= makeId('dlv', at);
            putItem({
                deliveryId,
                moduleId,
                itemId,
                to,
                channel,
                text,
                link,
                state: 'pending',
                at,
                updatedAt: at,
                ttl: LEDGER_TTL_MS,
                cause: 'background',
                key,
                managed,
                reserveId,
                policySource,
            });
            sweepExpired();
            trimLedger();
            saveLedger();
            if (deliverer) {
                const done = awaitDeliver(deliveryId);
                return done;
            }
            return { deliveryId, state: 'pending' };
        }
        catch (err) {
            stats.errors++;
            log(`[outbound-policy] submit 异常已收敛：${err && err.message ? err.message : err}`);
            return { deliveryId: null, state: 'error' };
        }
    }
    const { awaitDeliver, flushPending } = createDelivery({
        ensureOwnerFresh,
        log,
        currentDeliverer,
        stats,
        saveLedger,
        getItem,
        ledgerArray,
        setState,
        sweepExpired,
        commit,
    });
    function setDeliverer(fn) {
        deliverer = typeof fn === 'function' ? fn : null;
        return deliverer !== null;
    }
    const { statusOf, ledgerSnapshot, status } = createStatus({
        getConfig,
        log,
        sources,
        currentMode,
        stats,
        items,
        saveLedger,
        getItem,
        ledgerArray,
        sweepExpired,
        trimLedger,
        stateOf,
        pickSource,
        effectiveActiveName,
        ensureOwnerFresh,
    });
    function syncOwner() {
        const cfg = resolveConfig(getConfig);
        return reconcileOwners(cfg, ownerSignature(cfg));
    }
    function reconcileOwners(cfg, signature) {
        const changed = dropPending((item) => isGovernedTarget(item.to, cfg) !== (item.managed !== false), 'owner-changed');
        lastOwner = signature;
        if (changed)
            saveLedger();
        return changed;
    }
    function ensureOwnerFresh(cfg = resolveConfig(getConfig)) {
        const signature = ownerSignature(cfg);
        if (signature !== lastOwner)
            reconcileOwners(cfg, signature);
    }
    function dropModule(moduleId) {
        try {
            const name = String(moduleId ?? '');
            const changed = dropPending((it) => it.moduleId === name, 'module-unloaded');
            if (changed)
                saveLedger();
            return changed;
        }
        catch (err) {
            stats.errors++;
            return 0;
        }
    }
    syncOwner();
    function isGoverned(to) {
        try {
            const cfg = resolveConfig(getConfig);
            ensureOwnerFresh(cfg);
            return isGovernedTarget(to, cfg);
        }
        catch {
            return false;
        }
    }
    return {
        registerPolicySource,
        unregisterPolicySource,
        setActivePolicy,
        status,
        isGoverned,
        admit,
        commit,
        release,
        submit,
        statusOf,
        ledgerSnapshot,
        setDeliverer,
        flushPending,
        syncOwner,
        dropModule,
    };
}
export default createOutboundPolicy;
