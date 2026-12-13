const TZ_OFFSET_MS = 8 * 3600_000;
const pad = (n) => String(n).padStart(2, '0');
export function beijingDayKey(ms) {
    const d = new Date(Number(ms) + TZ_OFFSET_MS);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
