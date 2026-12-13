import { readJson } from "../../../../../src/core/store/index.js";
export const DEFAULT_TAGS = [
    '未完成',
    '牵挂',
    '好奇',
    '得意',
    '余韵',
    '学习',
    '创作',
    '练习',
    '整理',
    '生活',
    '分享',
    '问候',
    '陪伴',
    '关怀',
    '探索',
];
export const USER_TAGS_FILE = 'tags-user.json';
export function readUserTags(dataDirFn) {
    if (typeof dataDirFn !== 'function')
        return [];
    const raw = readJson(dataDirFn(USER_TAGS_FILE), []);
    if (!Array.isArray(raw))
        return [];
    return raw.map((t) => String(t ?? '').trim()).filter((t) => t && t.length <= 24);
}
export function mergeTags(userTags = []) {
    const seen = new Set();
    const out = [];
    for (const t of [...DEFAULT_TAGS, ...userTags.map((t) => String(t ?? '').trim())]) {
        if (!t || seen.has(t))
            continue;
        seen.add(t);
        out.push(t);
        if (out.length >= 40)
            break;
    }
    return out;
}
export function resolveTags(dataDirFn) {
    return mergeTags(readUserTags(dataDirFn));
}
export function isValidTag(tag, tags = DEFAULT_TAGS) {
    const s = String(tag ?? '').trim();
    return Boolean(s) && tags.includes(s);
}
