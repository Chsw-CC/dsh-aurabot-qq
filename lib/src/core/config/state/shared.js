export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export function deepMerge(base, over) {
    if (!isObj(over))
        return structuredClone(base);
    const out = structuredClone(base);
    for (const [k, v] of Object.entries(over)) {
        if (isObj(v) && isObj(out[k]))
            out[k] = deepMerge(out[k], v);
        else if (v !== undefined)
            out[k] = v;
    }
    return out;
}
