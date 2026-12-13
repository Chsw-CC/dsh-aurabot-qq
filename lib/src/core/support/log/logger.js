import { redact } from "./redact.js";
const levels = ['debug', 'info', 'warn', 'error'];
export function createLogger({ dsh, debugEnabled } = {}) {
    const ring = [];
    const listeners = new Set();
    let startup = true;
    function write(level, area, args) {
        const now = new Date();
        const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
            .map((n) => String(n).padStart(2, '0'))
            .join(':');
        const text = redact(args.map(format).join(' '));
        const entry = { t: now.getTime(), time, level, area, text };
        if (level === 'debug' && !debugEnabled?.())
            return entry;
        ring.push(entry);
        if (ring.length > 500)
            ring.shift();
        try {
            dsh?.logger?.[level]?.(`aurabot[${area}]: ${text}`);
        }
        catch { }
        for (const listener of listeners) {
            try {
                listener(entry);
            }
            catch { }
        }
        return entry;
    }
    function child(area) {
        return {
            debug: (...args) => write('debug', area, args),
            info: (...args) => write('info', area, args),
            warn: (...args) => write('warn', area, args),
            error: (...args) => write('error', area, args),
        };
    }
    return {
        ...child('core'),
        child,
        recent(limit = 200, filter = {}) {
            const count = Math.max(0, Math.min(500, Math.trunc(limit) || 0));
            if (!count)
                return [];
            return ring
                .filter((entry) => (!filter.area || filter.area === entry.area) &&
                (entry.level !== 'debug' || debugEnabled?.()) &&
                (!filter.level || levels.indexOf(entry.level) >= levels.indexOf(filter.level)))
                .slice(-count);
        },
        onEntry(listener, options) {
            if (startup && options?.replayStartup) {
                startup = false;
                for (const entry of ring)
                    listener(entry);
            }
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}
function format(value) {
    if (value instanceof Error)
        return value.message;
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value) ?? String(value);
    }
    catch {
        return String(value);
    }
}
