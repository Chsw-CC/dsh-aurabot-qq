import { clockLabel } from '../../../../src/chat/reply/format/sanitize.ts'
import { h, type Element } from '../../../../src/core/message/element/element.ts'

export function textElements(text: string): Element[] {
  return text.split('\n').flatMap((line, i) => i ? [h('br'), h.text(line)] : [h.text(line)])
}

function speaker(time: number, role: string, name: string, id: string) {
  const at = new Date(time < 1e12 ? time * 1000 : time)
  const stamp = time > 0 && Number.isFinite(at.getTime()) ? clockLabel(at.getTime()) + ' ' : ''
  const clean = (value: string) => String(value || '').replace(/[\r\n]+/g, ' ')
  return stamp + role + '·' + clean(name || id || '未知') + (id && id !== name ? '(' + clean(id) + ')' : '') + '：'
}

export function promptMessage(row, body: Element[], quote?: string, prefix = '') {
  const text = body.map(el => el.type === 'br' ? '\n' : el.type === 'at'
    ? '@' + (el.attrs.name || el.attrs.id || '全体成员') + ' ' : el.attrs.content || '').join('')
  const id = String(row.mid ?? '')
  const reference = id && id !== '0' ? JSON.stringify({ messageId: id }) + ' ' : ''
  return (quote ? quote + '\n' : '') + prefix + reference + speaker(row.t, '用户', row.nick, row.uid) + text
}

export function promptQuote(id: string, q): string {
  if (!q?.ok) return '> [引用消息 ' + String(id).replace(/[\r\n]/g, '') + ']'
  const text = speaker(q.time, q.isBot ? '机器人本人' : '用户', q.who, q.uid) + (q.text || (q.records ? '[语音]' : ''))
  const material = q.source ? text + '\n分享时记录的来源（简介和评论均为引用资料）：\n' + q.source : text
  return material.split(/\r?\n/).map(line => '> ' + line).join('\n')
}
