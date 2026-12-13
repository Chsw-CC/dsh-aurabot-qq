import { DEFAULT_EMOTIONS, emotionLabels, emotionProfiles, profileOf, resolveEmotion, } from "../../../../../../src/persona/emotions.js";
export const PURPOSE_STATE_VERSION = 1;
export const FOLLOW_UP_WEIGHT = 4;
export const DEFAULT_PURPOSE_CONFIG = Object.freeze({
    enabled: true,
    ownerUin: '',
    gapMinMs: 150 * 60 * 1000,
    gapMaxMs: 300 * 60 * 1000,
    initialDelayMinMs: 30 * 60 * 1000,
    dailyMax: 4,
    quietStart: '23:30',
    quietEnd: '08:30',
    idleThresholdMs: 30 * 60 * 1000,
    materialWindowHours: 72,
    feedWindowDays: 7,
    maxMaterials: 36,
    minMaterials: 2,
    retryMs: 15 * 60 * 1000,
    maxAttempts: 3,
    historyLimit: 60,
    pendingTtlDays: 14,
    maxCandidates: 6,
    promptMaxChars: 16000,
    pendingShareProbability: 0.5,
    lonelyEmotionWeight: 1.2,
    enviousEmotionWeight: 1.1,
    needRepeatPenalty: 0.72,
    needRepeatPenalty2: 0.65,
    driveHalfLifeHours: 8,
    riskScale: 1,
});
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
export function clampInt(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n))
        return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}
export function clip(text, max = 120) {
    const s = String(text ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return s.length > max ? `${s.slice(0, max)}…` : s;
}
export function redactNumbers(text) {
    return String(text ?? '').replace(/\b\d{6,12}\b/g, '[号码]');
}
