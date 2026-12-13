import { acknowledged } from "../bot/send-events.js";
import { PERSONA_MEMORY_MODULE } from "./privileged.js";
export const NOOP_LOG = { debug() { }, info() { }, warn() { }, error() { } };
export function safeLog(level, log, ...args) {
    const l = log || NOOP_LOG;
    const fn = typeof l?.[level] === 'function' ? l[level] : NOOP_LOG[level];
    try {
        fn(...args);
    }
    catch { }
}
export function outboundOf(core) {
    const svc = core && core.outbound;
    return svc && typeof svc.admit === 'function' ? svc : null;
}
export function outboundLogOf(core) {
    try {
        const l = core && core.logger;
        return l && typeof l.child === 'function' ? l.child('出站策略') : NOOP_LOG;
    }
    catch (error) {
        return NOOP_LOG;
    }
}
export function admitModuleCall(core, id, ask, log) {
    const svc = outboundOf(core);
    if (!svc)
        return { allow: true, verdict: null };
    try {
        const verdict = svc.admit({
            to: ask.chatId,
            moduleId: id,
            origin: 'module',
            cause: ask.cause || null,
            itemId: ask.itemId || null,
            at: Date.now(),
            allowDefer: false,
        });
        const action = verdict && verdict.action;
        const allow = action === 'allow';
        if (!allow)
            safeLog('warn', log, `模块「${id}」这次主动发送被策略拦下（${(verdict && verdict.reason) || action || 'deny'}）`);
        return { allow, verdict: verdict || null };
    }
    catch (error) {
        safeLog('warn', log, `出站判定出错，模块「${id}」这条按放行处理：`, error && error.message);
        return { allow: true, verdict: null };
    }
}
export function settleModuleCall(core, verdict, outcome, log) {
    const svc = outboundOf(core);
    if (!svc || typeof svc.commit !== 'function' || !verdict || !verdict.reserveId)
        return;
    try {
        svc.commit(verdict.reserveId, { deliveryId: verdict.deliveryId, outcome });
    }
    catch (error) {
        safeLog('warn', log, `出站结算失败（${outcome}）：`, error && error.message);
    }
}
export function governedSend(core, id, ask, run, log) {
    const svc = outboundOf(core);
    if (!svc)
        return run({ sourceModule: id });
    const declaresNotice = Boolean(ask?.turnNotice) && TURN_NOTICE_MODULES.has(id);
    const inTurn = declaresNotice &&
        typeof core.hub?.turnRunning === 'function' &&
        ask?.chatId &&
        core.hub.turnRunning(ask.chatId);
    if (inTurn) {
        safeLog('info', log, `模块「${id}」这条发送声明为回合内提示（画前/进度），直发不经代发决断`);
        return run({ sourceModule: id, outboundDone: true });
    }
    if (unreviewableBrokerSend(core, ask)) {
        safeLog('info', log, `模块「${id}」这条主动发送没有可审文本（图片/文件等），按「识别不了就直发」口径直接发出`);
        return run({ sourceModule: id, outboundDone: true });
    }
    const gate = admitModuleCall(core, id, ask, log);
    if (!gate.allow)
        return null;
    const verdict = gate.verdict;
    const delegate = brokerDelegable(core, verdict, ask);
    if (delegate) {
        return delegateToHost(core, id, ask, verdict, delegate, log);
    }
    const done = (value) => {
        settleModuleCall(core, gate.verdict, acknowledged(value) ? 'sent' : 'failed', log);
        return value;
    };
    let r;
    try {
        r = run({ sourceModule: id, outboundDone: true });
    }
    catch (error) {
        settleModuleCall(core, gate.verdict, 'failed', log);
        throw error;
    }
    if (r && typeof r.then === 'function') {
        return r.then(done, (error) => {
            settleModuleCall(core, gate.verdict, 'failed', log);
            throw error;
        });
    }
    return done(r);
}
export function reviewableTextOf(ask) {
    const text = ask && ask.text !== undefined ? String(ask.text) : '';
    return text.trim();
}
export function unreviewableBrokerSend(core, ask) {
    const svc = outboundOf(core);
    if (!svc)
        return false;
    if (reviewableTextOf(ask))
        return false;
    const to = String((ask && ask.chatId) || '');
    if (typeof svc.isGoverned !== 'function' || !svc.isGoverned(to))
        return false;
    try {
        const tier = typeof svc.status === 'function' ? svc.status().tier : null;
        return tier === 'broker';
    }
    catch {
        return false;
    }
}
export function brokerDelegable(core, verdict, ask) {
    const svc = outboundOf(core);
    if (!svc || typeof svc.submit !== 'function')
        return null;
    if (!verdict || verdict.action !== 'allow' || verdict.tier !== 'broker')
        return null;
    const text = ask && ask.text !== undefined ? String(ask.text) : '';
    if (!text.trim())
        return null;
    const to = String((ask && ask.chatId) || '');
    const governed = typeof svc.isGoverned === 'function' ? svc.isGoverned(to) : false;
    if (!governed)
        return null;
    return svc;
}
async function delegateToHost(core, id, ask, verdict, svc, log) {
    if (verdict && verdict.reserveId && typeof svc.release === 'function') {
        try {
            svc.release(verdict.reserveId, { reason: 'delegated-to-host' });
        }
        catch { }
    }
    try {
        const r = await svc.submit({
            moduleId: id,
            itemId: ask.itemId || '',
            to: String(ask.chatId),
            text: String(ask.text ?? ''),
            at: Date.now(),
        }, { hostDelegate: true });
        const state = r && typeof r === 'object' ? String(r.state || '') : '';
        if (state === 'sent')
            return { message_id: 'delegated-' + r.deliveryId };
        if (state === 'pending' || state === 'queued')
            return { queued: true, deliveryId: r.deliveryId };
        safeLog('warn', log, `模块「${id}」这条代发没发出去（${state || 'unknown'}）`);
        return null;
    }
    catch (error) {
        safeLog('warn', log, `模块「${id}」代发出错：`, error && error.message);
        return null;
    }
}
export const GOVERNED_HUB_METHODS = new Set([
    'sendText',
    'sendSegments',
    'sendImage',
    'sendFile',
    'sendVoiceFile',
    'deliver',
]);
export const TURN_NOTICE_MODULES = new Set(['imagegen']);
export function governScopedCall(core, id, name, args, log) {
    const [chatId, a, b, c] = args;
    const optsOf = (...idxs) => {
        for (const i of idxs) {
            const v = args[i];
            if (v && typeof v === 'object')
                return v;
        }
        return null;
    };
    const turnNotice = (opts) => Boolean(opts && opts.turnNotice === true);
    switch (name) {
        case 'sendText':
            return governedSend(core, id, { chatId, text: a, turnNotice: turnNotice(optsOf(5)) }, (extra) => {
                const last = args[5];
                const opts = last && typeof last === 'object' ? { ...last, ...extra } : extra;
                return core.hub.sendText(chatId, a, args[2], args[3], args[4], opts);
            }, log);
        case 'sendSegments':
            return governedSend(core, id, { chatId, text: '', turnNotice: turnNotice(optsOf(3)) }, (extra) => {
                const last = args[3];
                const opts = last && typeof last === 'object' ? { ...last, ...extra } : extra;
                return core.hub.sendSegments(chatId, a, b, opts);
            }, log);
        case 'sendImage':
            return governedSend(core, id, { chatId, turnNotice: turnNotice(optsOf(4)) }, (extra) => {
                const last = args[4];
                const opts = last && typeof last === 'object' ? { ...last, ...extra } : extra;
                return core.hub.sendImage(chatId, a, args[2], args[3], opts);
            }, log);
        case 'sendFile':
            return governedSend(core, id, { chatId }, () => core.hub.sendFile(chatId, a, b), log);
        case 'sendVoiceFile':
            return governedSend(core, id, { chatId }, () => core.hub.sendVoiceFile(chatId, a, b), log);
        case 'deliver': {
            const opts = b && typeof b === 'object' ? b : {};
            if (opts.enginePolicy)
                return core.hub.deliver(chatId, a, opts);
            return governedSend(core, id, { chatId, text: a, turnNotice: turnNotice(opts) }, (extra) => core.hub.deliver(chatId, a, { ...opts, ...extra }), log);
        }
        default:
            return null;
    }
}
export function scopeCoreForModule(core, id, setCoreConfig, compat = null) {
    if (!core || !core.hub || typeof core.hub.subagentFor !== 'function') {
        return setCoreConfig ? { ...core, setConfig: setCoreConfig } : core || {};
    }
    const obLog = outboundLogOf(core);
    const scopedHub = {};
    for (const name of Object.getOwnPropertyNames(core.hub)) {
        if (name === 'runSubagentTurn' || name === 'subagentFor')
            continue;
        const d = Object.getOwnPropertyDescriptor(core.hub, name);
        if (!d)
            continue;
        if (typeof d.get === 'function') {
            Object.defineProperty(scopedHub, name, {
                enumerable: true,
                configurable: true,
                get: () => core.hub[name],
            });
        }
        else if (typeof d.value === 'function') {
            const fn = d.value;
            if (GOVERNED_HUB_METHODS.has(name)) {
                Object.defineProperty(scopedHub, name, {
                    enumerable: true,
                    configurable: true,
                    value: (...args) => governScopedCall(core, id, name, args, obLog),
                });
            }
            else {
                Object.defineProperty(scopedHub, name, {
                    enumerable: true,
                    configurable: true,
                    value: (...args) => fn.apply(core.hub, args),
                });
            }
        }
        else {
            Object.defineProperty(scopedHub, name, {
                enumerable: true,
                configurable: true,
                get: () => core.hub[name],
                set: (v) => {
                    core.hub[name] = v;
                },
            });
        }
    }
    Object.defineProperty(scopedHub, 'runSubagentTurn', {
        enumerable: true,
        configurable: true,
        value: (name, title, prompt, opts = {}) => core.hub.subagentFor(id)(name, title, prompt, opts),
    });
    return new Proxy(core, {
        get(target, key, recv) {
            if (key === 'hub')
                return scopedHub;
            if (key === 'setConfig' && setCoreConfig)
                return setCoreConfig;
            if (key === 'personaMemoryBridge')
                return id === PERSONA_MEMORY_MODULE ? compat?.personaMemoryBridge : undefined;
            if (key === 'outbound')
                return undefined;
            return Reflect.get(target, key, recv);
        },
        getPrototypeOf() {
            return null;
        },
    });
}
