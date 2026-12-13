function cleanName(raw) {
    return String(raw ?? '').trim();
}
export function normalizeCommandOverride(raw) {
    if (!raw || typeof raw !== 'object')
        return undefined;
    const o = raw;
    const out = {};
    if (Array.isArray(o.aliases)) {
        const list = [
            ...new Set(o.aliases
                .map((item) => cleanName(item))
                .filter((item) => Boolean(item) && !/\s/.test(item))),
        ];
        if (list.length)
            out.aliases = list;
    }
    if (Array.isArray(o.disabledNames)) {
        const list = [...new Set(o.disabledNames.map((item) => cleanName(item)).filter(Boolean))];
        if (list.length)
            out.disabledNames = list;
    }
    if (o.cooldownSec !== undefined && o.cooldownSec !== null && o.cooldownSec !== '') {
        const sec = Number(o.cooldownSec);
        if (Number.isFinite(sec) && sec > 0)
            out.cooldownSec = Math.min(86400, Math.round(sec));
    }
    if (Array.isArray(o.authorities)) {
        const levels = [
            ...new Set(o.authorities
                .map((item) => Number(item))
                .filter((n) => Number.isInteger(n) && n >= 0 && n <= 5)),
        ].sort((a, b) => a - b);
        out.authorities = levels;
    }
    return Object.keys(out).length ? out : undefined;
}
export function normalizeCommandOverrides(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        const name = cleanName(key);
        if (!name)
            continue;
        const normalized = normalizeCommandOverride(value);
        if (normalized)
            out[name] = normalized;
    }
    return out;
}
export function defaultAuthoritiesFor(authority = 1) {
    const min = Math.max(0, Math.min(5, Math.round(Number(authority) || 0)));
    const levels = [];
    for (let level = min; level <= 5; level++)
        levels.push(level);
    return levels;
}
