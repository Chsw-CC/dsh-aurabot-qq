export const defaultMediaLimits = { maxImages: 8 };
function bounded(value, fallback, max) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), max) : fallback;
}
export function mediaLimits(value) {
    return {
        maxImages: bounded(value?.maxImages, defaultMediaLimits.maxImages, 16),
    };
}
export function fileLimitBytes(config) {
    return bounded(config.files?.maxMB, 50, 2048) * 1048576;
}
