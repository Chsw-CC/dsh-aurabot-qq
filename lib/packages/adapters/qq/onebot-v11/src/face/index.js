import { FACE_TABLE } from "./table.js";
export const COMMON_FACES = (() => {
    const out = {};
    for (const f of FACE_TABLE)
        if (!f.hide && out[f.name] === undefined)
            out[f.name] = Number(f.id);
    for (const f of FACE_TABLE)
        if (out[f.name] === undefined)
            out[f.name] = Number(f.id);
    return out;
})();
export function buildFaceIndex(catalog) {
    const byName = new Map();
    const byId = new Map();
    const entries = [];
    for (const p of catalog?.packs || [])
        for (const e of p.emojis || [])
            entries.push(e);
    entries.sort((a, c) => Number(Boolean(a.is_super)) - Number(Boolean(c.is_super)));
    for (const e of entries) {
        const id = String(e.q_sid ?? '');
        if (!/^\d+$/.test(id))
            continue;
        const name = String(e.q_des || '')
            .replace(/^\//, '')
            .trim();
        if (!name)
            continue;
        if (!byId.has(id))
            byId.set(id, name);
        for (const n of [name, ...(e.emoji_name_alias || [])]
            .map((x) => String(x).replace(/^\//, '').trim())
            .filter(Boolean)) {
            if (!byName.has(n))
                byName.set(n, Number(id));
        }
    }
    return { byName, byId };
}
const COMMON_INDEX = (() => {
    const byName = new Map(Object.entries(COMMON_FACES));
    const byId = new Map(FACE_TABLE.map((f) => [String(f.id), f.name]));
    for (const [n, id] of Object.entries(COMMON_FACES))
        if (!byId.has(String(id)))
            byId.set(String(id), n);
    return { byName, byId };
})();
export function createFaces({ bot, log } = {}) {
    let index = COMMON_INDEX;
    let at = 0;
    let loading = null;
    function refresh() {
        if (loading || (at && Date.now() - at < 24 * 3600_000))
            return loading;
        loading = Promise.resolve()
            .then(() => {
            const account = bot?.();
            return account?.platform === 'qq'
                ? account.internal('fetch_sys_faces', {}, { timeoutMs: 15000 })
                : null;
        })
            .then((r) => {
            const built = buildFaceIndex(r?.packs ? r : r?.data);
            if (built.byName.size)
                index = {
                    byName: new Map([...COMMON_INDEX.byName, ...built.byName]),
                    byId: new Map([...COMMON_INDEX.byId, ...built.byId]),
                };
        })
            .catch((error) => log?.debug?.('取 QQ 系统表情目录失败，用内置的常用表情：', error.message))
            .finally(() => {
            at = Date.now();
            loading = null;
        });
        return loading;
    }
    return {
        refresh,
        idOf: (name) => {
            refresh();
            return index.byName.get(String(name || '')
                .replace(/^\//, '')
                .trim());
        },
        nameOf: (id) => {
            refresh();
            return index.byId.get(String(id));
        },
    };
}
