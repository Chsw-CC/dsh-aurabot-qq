interface FenceRange { start: number; end: number }

/** Fences can start directly inside a Satori envelope. Match marker runs atomically:
 * the closing run belongs to the code, the following </message> belongs to Satori. */
export function fenceRanges(text: string): FenceRange[] {
  const ranges: FenceRange[] = []
  const tokens = /<message\s*>|<\/message\s*>|`{3,}|~{3,}/gi
  const trailingSpace = /[ \t]*/y
  let messageDepth = 0
  let open: RegExpExecArray | undefined
  let openerLineEnd = -1
  for (let token; (token = tokens.exec(text));) {
    const value = token[0]
    if (value.startsWith('<')) {
      if (open) {
        // In compact, unclosed examples the first </message> terminates the bubble.
        // A closing fence immediately following a literal tag still belongs to the code.
        trailingSpace.lastIndex = tokens.lastIndex
        trailingSpace.exec(text)
        if (messageDepth && token.index < openerLineEnd && value.startsWith('</')
          && !text.startsWith(open[0], trailingSpace.lastIndex)) {
          ranges.push({ start: open.index, end: token.index })
          open = undefined
          messageDepth--
        }
      } else {
        messageDepth = value.startsWith('</') ? Math.max(0, messageDepth - 1) : messageDepth + 1
      }
    } else if (!open) {
      open = token
      if (open.index >= openerLineEnd) {
        const newline = text.indexOf('\n', tokens.lastIndex)
        openerLineEnd = newline < 0 ? text.length : newline
      }
    } else if (value[0] === open[0][0] && value.length >= open[0].length) {
      // In multiline code a marker embedded in a source line is literal.
      if (token.index > openerLineEnd) {
        const lineStart = text.lastIndexOf('\n', token.index - 1) + 1
        trailingSpace.lastIndex = tokens.lastIndex
        trailingSpace.exec(text)
        const after = trailingSpace.lastIndex
        if (text.slice(lineStart, token.index).trim() ||
          (after < text.length && !/[\r\n<]/.test(text[after]))) continue
      }
      ranges.push({ start: open.index, end: tokens.lastIndex })
      open = undefined
    }
  }
  if (open) ranges.push({ start: open.index, end: text.length })
  return ranges
}

/** Keep literal code separate while projecting or formatting its surrounding prose. */
export function fencedParts(text: string) {
  const parts: Array<{ value: string; code: boolean }> = []
  let cursor = 0
  for (const { start, end } of fenceRanges(text)) {
    if (start > cursor) parts.push({ value: text.slice(cursor, start), code: false })
    parts.push({ value: text.slice(start, end), code: true })
    cursor = end
  }
  if (cursor < text.length) parts.push({ value: text.slice(cursor), code: false })
  return parts
}
