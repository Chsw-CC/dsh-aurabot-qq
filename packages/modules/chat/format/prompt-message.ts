import { h, type Element } from '../../../../src/core/message/element/element.ts'

export function messageTime(value: number) {
  const time = value < 1e12 ? value * 1000 : value
  const date = new Date(time)
  return value > 0 && Number.isFinite(date.getTime()) ? date.toISOString() : undefined
}

export function textElements(text: string): Element[] {
  return text.split('\n').flatMap((line, i) => i ? [h('br'), h.text(line)] : [h.text(line)])
}

export function promptMessage(row, body: Element[], quote?: Element) {
  return h.stringify(h('message', {
    id: row.mid && row.mid !== '0' ? row.mid : undefined,
    'aura:time': messageTime(row.t),
  }, [h('author', { id: row.uid, name: row.nick }), ...(quote ? [quote] : []), ...body]))
}

export function promptQuote(id: string, q): Element {
  const children: Element[] = []
  if (q?.ok) {
    children.push(h('author', { id: q.uid || undefined, name: q.who || undefined,
      'aura:self': q.isBot || undefined }), ...textElements(q.text || ''))
    if (!q.text && q.records) children.push(h.text('[语音]'))
  }
  return h('quote', { id, 'aura:time': messageTime(q?.time) }, children)
}
