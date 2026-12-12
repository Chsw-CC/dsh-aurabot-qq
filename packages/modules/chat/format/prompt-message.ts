import { clockLabel } from '../../../../src/chat/reply/format/sanitize.ts'
import { h } from 'aurabot'
import { type Element } from '../../../../src/core/message/element/element.ts'

export function textElements(text: string): Element[] {
  return text.split('\n').flatMap((line, i) => (i ? [h('br'), h.text(line)] : [h.text(line)]))
}

export function escapeXmlAttr(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function formatXmlAttrs(entries: Array<[string, unknown]>): string {
  const parts: string[] = []
  for (const [key, val] of entries) {
    if (val === undefined || val === null) continue
    const str = String(val)
      .replace(/[\r\n]+/g, ' ')
      .trim()
    if (!str) continue
    parts.push(`${key}="${escapeXmlAttr(str)}"`)
  }
  return parts.length ? ' ' + parts.join(' ') : ''
}

function formatTimeAttr(time?: number): string {
  if (!time || time <= 0) return ''
  const at = new Date(time < 1e12 ? time * 1000 : time)
  return Number.isFinite(at.getTime()) ? clockLabel(at.getTime()) : ''
}

function renderBody(body: Element[]): string {
  return body
    .map((el) => {
      if (el.type === 'br') return '\n'
      if (el.type === 'at') {
        const id = String(el.attrs?.id ?? '').trim()
        const name = String(el.attrs?.name ?? '').trim()
        if (id) {
          return `<at${formatXmlAttrs([
            ['id', id],
            ['name', name],
          ])}/> `
        }
        return '@' + (name || '全体成员') + ' '
      }
      return String(el.attrs?.content ?? '')
    })
    .join('')
}

export interface PromptMessageRow {
  mid?: string
  uid?: string
  nick?: string
  isBot?: boolean
  role?: string
  authority?: number
  alias?: string
  affinity?: string | number
  t?: number
}

export function promptMessage(
  row: PromptMessageRow,
  body: Element[],
  quote?: string,
  prefix = '',
  seenSenders?: Set<string>,
) {
  const text = renderBody(body)
  const seqMatch = typeof prefix === 'string' ? prefix.match(/^\s*\[(\d+)\]\s*$/) : null
  const seq = seqMatch ? seqMatch[1] : ''
  const leading = seqMatch ? '' : prefix || ''
  const rawId = String(row?.mid ?? '').trim()
  const id = rawId && rawId !== '0' ? rawId : ''
  const uid = String(row?.uid ?? '').trim()
  const nick = String(row?.nick ?? '').trim()
  const role = row?.isBot ? 'bot' : String(row?.role ?? '').trim()
  const authNum = Number(row?.authority)
  const authority = Number.isFinite(authNum) && authNum > 0 ? String(Math.trunc(authNum)) : ''
  const alias = String(row?.alias ?? '').trim()
  const first = !uid || !seenSenders?.has(uid)
  if (uid) seenSenders?.add(uid)
  const attrs = formatXmlAttrs([
    ['seq', first ? seq : ''],
    ['id', id],
    ['userId', uid],
    ['userName', first ? nick || uid : ''],
    ['alias', first && alias !== nick ? alias : ''],
    ['role', first ? role : ''],
    ['authority', first ? authority : ''],
    ['affinity', first ? row?.affinity : undefined],
    ['time', formatTimeAttr(row?.t)],
  ])
  return `${leading}${quote || ''}<message${attrs}>${text}</message>`
}

export function promptQuote(id: string, q): string {
  const cleanId = String(id ?? '')
    .replace(/[\r\n]/g, '')
    .trim()
  if (!q?.ok) return `<quote${formatXmlAttrs([['id', cleanId]])}/>`
  const content = q.text || (q.records ? '[语音]' : '')
  const attrs = formatXmlAttrs([
    ['id', cleanId],
    ['userId', q.uid],
    ['userName', q.who || q.uid],
    ['role', q.isBot ? 'bot' : ''],
    ['time', formatTimeAttr(q.time)],
    ['content', content],
    ['source', q.source],
  ])
  return `<quote${attrs}/>`
}
