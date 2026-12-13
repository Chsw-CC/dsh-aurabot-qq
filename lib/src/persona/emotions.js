export const MAX_EMOTIONS = 24;
export const EMOTION_KEY_RE = /^[a-z][a-z0-9_-]{0,23}$/;
export const DEFAULT_EMOTIONS = Object.freeze([
    Object.freeze({ key: 'happy', label: '开心', icon: '😄', valence: 0.8, arousal: 0.8 }),
    Object.freeze({ key: 'warm', label: '亲近', icon: '🥰', valence: 0.7, arousal: 0.4 }),
    Object.freeze({ key: 'calm', label: '平静', icon: '😊', valence: 0.1, arousal: 0.3 }),
    Object.freeze({ key: 'down', label: '低落', icon: '😔', valence: -0.6, arousal: 0.25 }),
    Object.freeze({ key: 'annoyed', label: '烦躁', icon: '😠', valence: -0.7, arousal: 0.75 }),
]);
const EMOTION_ALIASES = {
    curious: 'happy',
    excited: 'happy',
    amused: 'happy',
    proud: 'happy',
    affectionate: 'warm',
    content: 'calm',
    bored: 'calm',
    lonely: 'down',
    worried: 'down',
    envious: 'annoyed',
    angry: 'annoyed',
    sad: 'down',
};
export function defaultEmotions() {
    return DEFAULT_EMOTIONS.map((item) => ({ ...item }));
}
const clamp = (v, lo, hi, fallback = 0) => {
    const n = Number(v);
    if (!Number.isFinite(n))
        return fallback;
    return Math.min(hi, Math.max(lo, n));
};
function cleanLabel(raw, fallback = '') {
    const text = String(raw ?? '')
        .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return Array.from(text).slice(0, 8).join('') || fallback;
}
function cleanIcon(raw) {
    return Array.from(String(raw ?? '').replace(/\s+/g, ''))
        .slice(0, 2)
        .join('');
}
export const FALLBACK_EMOTION_ICON = '💭';
export function normalizeEmotions(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
        if (!item || typeof item !== 'object' || Array.isArray(item))
            continue;
        const key = String(item.key ?? '')
            .trim()
            .toLowerCase();
        if (!EMOTION_KEY_RE.test(key) || seen.has(key))
            continue;
        seen.add(key);
        out.push({
            key,
            label: cleanLabel(item.label, key),
            icon: cleanIcon(item.icon),
            valence: clamp(item.valence, -1, 1, 0.2),
            arousal: clamp(item.arousal, 0, 1, 0.5),
        });
        if (out.length >= MAX_EMOTIONS)
            break;
    }
    return out.length ? out : defaultEmotions();
}
export function emotionKeys(emotions) {
    return new Set(normalizeEmotions(emotions).map((item) => item.key));
}
export function emotionMap(emotions) {
    const map = new Map();
    for (const item of normalizeEmotions(emotions))
        map.set(item.key, item);
    return map;
}
export function emotionLabels(emotions) {
    const labels = {};
    for (const item of normalizeEmotions(emotions))
        labels[item.key] = item.label;
    return labels;
}
export function emotionProfiles(emotions) {
    const profiles = {};
    for (const item of normalizeEmotions(emotions))
        profiles[item.key] = { valence: item.valence, arousal: item.arousal };
    return profiles;
}
export function profileOf(emotions, key) {
    const map = emotionMap(emotions);
    const direct = map.get(String(key || ''));
    if (direct)
        return { valence: direct.valence, arousal: direct.arousal };
    const resolved = resolveEmotion(emotions, key);
    const item = resolved ? map.get(resolved) : undefined;
    return item ? { valence: item.valence, arousal: item.arousal } : { valence: 0, arousal: 0.4 };
}
export function resolveEmotion(emotions, key) {
    const list = normalizeEmotions(emotions);
    const want = String(key || '').trim();
    if (!want)
        return '';
    const lowered = want.toLowerCase();
    const exact = list.find((item) => item.key === lowered || item.label === want);
    if (exact)
        return exact.key;
    const aliasKey = EMOTION_ALIASES[lowered];
    if (aliasKey) {
        const aliased = list.find((item) => item.key === aliasKey);
        if (aliased)
            return aliased.key;
    }
    const target = (DEFAULT_EMOTIONS.find((item) => item.key === (aliasKey || lowered)) || {}).valence !==
        undefined
        ? DEFAULT_EMOTIONS.find((item) => item.key === (aliasKey || lowered))
        : null;
    if (!target || !list.length)
        return '';
    let best = '';
    let bestScore = Infinity;
    for (const item of list) {
        const score = Math.abs(item.valence - target.valence) + Math.abs(item.arousal - target.arousal) * 0.5;
        if (score < bestScore) {
            bestScore = score;
            best = item.key;
        }
    }
    return best;
}
export function normalizeEmotionVector(raw, emotions) {
    const out = {};
    if (!raw || typeof raw !== 'object')
        return out;
    for (const item of normalizeEmotions(emotions)) {
        const v = Number(raw[item.key]);
        if (Number.isFinite(v))
            out[item.key] = clamp(v, 0, 1, 0);
    }
    return out;
}
const HOUR = 3600_000;
export function deriveEmotionVector({ vector = {}, at = 0, boost = null, halfLifeHours = 6, now = Date.now(), emotions = DEFAULT_EMOTIONS, } = {}) {
    const next = normalizeEmotionVector(vector, emotions);
    const last = Number(at) || 0;
    const hours = last > 0 ? Math.min(72, Math.max(0, (now - last) / HOUR)) : 0;
    const decay = Math.pow(0.5, hours / Math.max(0.1, Number(halfLifeHours) || 6));
    for (const key of Object.keys(next))
        next[key] = clamp(next[key] * decay, 0, 1, 0);
    const boosts = [];
    if (typeof boost === 'string')
        boosts.push([boost, 0.45]);
    else if (Array.isArray(boost))
        for (const key of boost)
            boosts.push([String(key), 0.45]);
    else if (boost && typeof boost === 'object')
        for (const [key, value] of Object.entries(boost))
            boosts.push([String(key), value]);
    const known = emotionKeys(emotions);
    for (const [rawKey, rawWeight] of boosts) {
        const key = resolveEmotion(emotions, rawKey);
        if (!key || !known.has(key))
            continue;
        const weight = clamp(rawWeight, 0, 1, 0.45);
        if (!weight)
            continue;
        next[key] = clamp((next[key] || 0) + weight, 0, 1, 0);
    }
    return { vector: next, at: now };
}
export function topEmotion(vector, emotions, min = 0.02) {
    const list = normalizeEmotions(emotions);
    const normalized = normalizeEmotionVector(vector, list);
    let best = null;
    for (const item of list) {
        const value = normalized[item.key] || 0;
        if (value < min)
            continue;
        if (!best || value > best.value)
            best = { key: item.key, label: item.label, icon: item.icon || FALLBACK_EMOTION_ICON, value };
    }
    return best;
}
