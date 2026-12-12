export function formatMarketUpdatedAt(iso?: string | null): string {
  const text = String(iso || '').trim()
  if (!text) return ''
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'shortOffset',
    })
    const parts: Record<string, string> = {}
    for (const part of fmt.formatToParts(date)) parts[part.type] = part.value
    if (parts.year && parts.month && parts.day && parts.hour && parts.minute && parts.second) {
      const tz = parts.timeZoneName ? ` (${parts.timeZoneName})` : ''
      return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}${tz}`
    }
  } catch {}
  return date.toLocaleString()
}
