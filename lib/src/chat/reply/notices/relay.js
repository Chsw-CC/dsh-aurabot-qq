import { ownerId } from "../../../core/config/owners.js";
const KEY = { approval: 'approval', question: 'question' };
export function normalizeWorkspace(path) {
    return String(path || '')
        .trim()
        .replace(/[\\/]+$/, '')
        .replace(/\\/g, '/')
        .toLowerCase();
}
export function createNoticeRelay({ getConfig, workspaceOf, compose, log, windowMs = 8000, maxItems = 8, retryMax = 2, retryDelayMs = 10000, } = {}) {
    const seen = new Map();
    const buf = new Map();
    let timer = null;
    let disposed = false;
    let retry = 0;
    function windowMsNow() {
        try {
            const sec = Number(getConfig?.()?.notice?.windowSec);
            if (!Number.isFinite(sec))
                return windowMs;
            return Math.min(60, Math.max(1, Math.round(sec))) * 1000;
        }
        catch (error) {
            return windowMs;
        }
    }
    function enabled(kind, sessionId) {
        const cfg = getConfig?.() || {};
        if (disposed || !cfg.enabled || !ownerId(cfg))
            return false;
        const n = cfg.notice || {};
        if (n.enabled === false)
            return false;
        if (n[kind] === false)
            return false;
        const ws = normalizeWorkspace(workspaceOf?.(sessionId));
        const override = ws ? n.workspaces?.[ws] : undefined;
        if (override && typeof override[kind] === 'boolean')
            return override[kind];
        return true;
    }
    function prune() {
        if (seen.size <= 200)
            return;
        for (const [k, t] of seen)
            if (Date.now() - t > 6 * 3600_000)
                seen.delete(k);
    }
    function take() {
        const items = [...buf.values()];
        buf.clear();
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        return items;
    }
    function schedule(ms) {
        if (timer)
            clearTimeout(timer);
        timer = setTimeout(() => {
            Promise.resolve()
                .then(flush)
                .catch(() => { });
        }, ms);
        timer.unref?.();
    }
    async function flush() {
        const items = take();
        if (!items.length)
            return false;
        let ok = false;
        try {
            ok = (await compose?.(items)) === true;
        }
        catch (error) {
            log?.warn?.('上报推送失败：', error.message);
        }
        if (ok) {
            retry = 0;
            log?.info?.(`上报推送成功：${items.length} 条`);
            return true;
        }
        if (retry >= retryMax) {
            retry = 0;
            log?.warn?.(`上报有 ${items.length} 条一直没推出去，放弃：${items.map((it) => it.title || it.tool || it.kind).join('、')}`);
            return false;
        }
        retry += 1;
        log?.info?.(`上报推送没成功（第 ${retry} 次重试）：${items.length} 条`);
        if (disposed)
            return false;
        for (const it of items)
            buf.set(it.id, it);
        schedule(retryDelayMs);
        return false;
    }
    function announce(kind, info) {
        if (!KEY[kind])
            return false;
        if (!enabled(kind, info?.sessionId))
            return false;
        const key = String(info?.id || '');
        if (!key || seen.has(key))
            return false;
        seen.set(key, Date.now());
        prune();
        buf.set(key, { kind, at: Date.now(), ...info });
        if (buf.size >= maxItems) {
            schedule(0);
            return true;
        }
        if (!timer)
            schedule(windowMsNow());
        return true;
    }
    function cancel(id) {
        const key = String(id || '');
        if (!key)
            return false;
        const had = buf.delete(key);
        if (had && buf.size === 0 && timer) {
            clearTimeout(timer);
            timer = null;
        }
        return had;
    }
    function clear() {
        take();
        seen.clear();
    }
    function dispose() {
        disposed = true;
        clear();
    }
    return { announce, enabled, cancel, flush, clear, dispose, pending: () => buf.size, seen };
}
