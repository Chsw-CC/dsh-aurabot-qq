import { fenceRanges } from './code-fences.ts'

// Only a trailer following a completed model message can write a group impression.
export function stripGlimpses(text: string) {
  const strip = (part: string) => part.replace(/<glimpse\b[^<>]*\/?>/gi, '')
  // 代码块里展示的 <glimpse/> 示例是模型给的代码，不能当尾部标记剥掉。
  const ranges = fenceRanges(text)
  if (!ranges.length) return strip(text)
  let out = ''
  let cursor = 0
  for (const { start, end } of ranges) {
    if (start > cursor) out += strip(text.slice(cursor, start))
    out += text.slice(start, end)
    cursor = end
  }
  if (cursor < text.length) out += strip(text.slice(cursor))
  return out
}

export function parseGlimpse(raw: string) {
  const end = raw.lastIndexOf('</message>')
  if (end < 0) return
  const tail = raw.slice(end + 10).replace(/(?:⟦\/REPLY⟧|<(?:mood|affinity|await-reply|end-dialogue)\b[^<>]*\/>)/gi, '').trim()
  const match = /^<glimpse\s+kind="(friend|topic)"\s+text="([^"<>\r\n]{1,80})"\s*\/>$/u.exec(tail)
  const text = match?.[2].trim()
  if (!match || !text || /密码|口令|验证码|密钥|秘钥|令牌|身份证|银行卡|手机号|https?:|token|api.?key|secret|password|bearer|cookie|sk-|[\w-]{24,}|\d{6,}/i.test(text)) return
  return { kind: match[1], text }
}
