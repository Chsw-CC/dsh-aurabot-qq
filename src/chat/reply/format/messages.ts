import { messageRanges } from '../../../core/message/element/parse.ts'
import { codeRanges, insideCode } from './tool-ranges.ts'

export const MESSAGE_FORMAT = '使用 Satori 消息格式。每条要发的话都放在一对 <message> 和 </message> 里。分两条时写 <message>第一句话</message><message>第二句话</message>。同一条内可用 <br/> 换行，字面的 &、<、> 分别写为 &amp;、&lt;、&gt;。'

export function splitReplyMessages(raw: string) {
  const messages: Array<{ body: string; framed: boolean }> = []
  const code = raw.includes('`') || raw.includes('~~~') ? codeRanges(raw) : []
  function legacy(start: number, end: number) {
    let cursor = start
    for (const match of raw.slice(start, end).matchAll(/\|{3,}/g)) {
      const index = start + match.index
      if (insideCode(code, index, index + match[0].length)) continue
      add(cursor, index, false)
      cursor = index + match[0].length
    }
    add(cursor, end, false)
  }
  function add(start: number, end: number, framed: boolean) {
    const body = raw.slice(start, end).trim()
    if (body) messages.push({ body, framed })
  }
  let cursor = 0
  if (/<message\b/i.test(raw)) {
    // Ignore literal markup in code samples while retaining source offsets.
    let masked = '', offset = 0
    for (const range of code) {
      masked += raw.slice(offset, range.start) + ' '.repeat(range.end - range.start)
      offset = range.end
    }
    masked += raw.slice(offset)
    // Legacy action tags may be unpaired. They are interpreted by parseReply after framing.
    masked = masked.replace(/<(?:at|reply|sticker|face)[:：][^<>]*>|<poke(?:\s[^<>]*)?>/gi, tag => ' '.repeat(tag.length))
    for (const range of messageRanges(masked)) {
      legacy(cursor, range.start)
      add(range.contentStart, range.contentEnd, true)
      cursor = range.end
    }
  }
  legacy(cursor, raw.length)
  return messages
}
