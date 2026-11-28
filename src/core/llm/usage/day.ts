const TZ_OFFSET_MS = 8 * 3600_000

const pad = (n: number): string => String(n).padStart(2, '0')

/** UTC 毫秒 → 北京时间日期 'YYYY-MM-DD'。 */
export function beijingDayKey (ms: number): string {
  const d = new Date(Number(ms) + TZ_OFFSET_MS)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
