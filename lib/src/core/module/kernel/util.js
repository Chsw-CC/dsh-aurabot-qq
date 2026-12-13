export function lazyProxy(get) {
    return new Proxy({}, {
        get(_, k) {
            const t = get();
            if (!t)
                return undefined;
            const v = t[k];
            return typeof v === 'function' ? v.bind(t) : v;
        },
        has: (_, k) => Boolean(get() && k in get()),
    });
}
export const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export function deepMerge(base, over) {
    if (!isObj(over))
        return over === undefined ? base : over;
    const out = { ...(isObj(base) ? base : {}) };
    for (const [k, v] of Object.entries(over))
        out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
    return out;
}
