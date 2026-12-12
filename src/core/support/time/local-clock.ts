const pad2 = (n: number) => String(n).padStart(2, '0')
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

export function localPeriodLabel(hour: number): string {
  if (hour < 6) return '凌晨'
  if (hour < 12) return '上午'
  if (hour < 14) return '中午'
  if (hour < 18) return '下午'
  return '晚上'
}

export function localOffsetLabel(date = new Date()): string {
  const offsetMin = -date.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMin)
  return `UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
}

export function formatLocalDateTime(at: number | Date = Date.now()): string {
  const d = at instanceof Date ? at : new Date(at)
  if (!Number.isFinite(d.getTime())) return '时间不详'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatLocalTimestamp(at: number | Date = Date.now()): string {
  const d = at instanceof Date ? at : new Date(at)
  if (!Number.isFinite(d.getTime())) return '时间不详'
  return `${formatLocalDateTime(d)}:${pad2(d.getSeconds())} (${localOffsetLabel(d)})`
}

export function formatLocalClockAnchor(at: number | Date = Date.now()): string {
  const d = at instanceof Date ? at : new Date(at)
  const safe = Number.isFinite(d.getTime()) ? d : new Date()
  const weekday = `星期${WEEKDAYS[safe.getDay()]}`
  const period = localPeriodLabel(safe.getHours())
  return `<clock local="${formatLocalDateTime(safe)}" weekday="${weekday}" period="${period}" tz="${localOffsetLabel(safe)}"/>`
}
