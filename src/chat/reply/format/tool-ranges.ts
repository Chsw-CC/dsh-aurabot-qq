// 清洗：Markdown、协议残片、工具调用文本、思考前缀、提示词复读，全在这里剥掉。
// 出站清洗与截断也在这一层，因为它和区间表共用同一套坐标。

import { fenceRanges } from './code-fences.ts'
import { type ToolTextRangesOptions, stripMarkdown, stripZeroWidth, FULLWIDTH, EXPLAIN_CONTEXT, PROTO_ATTRS, PROTO_NAMES } from './sanitize.ts'

export function codeRanges (raw) {
  const ranges = []
  const chars = String(raw).split('')
  // 代码围栏既可能从行首开始（~~~ / 未闭合 ```，由 fenceRanges 认），
  // 也可能夹在行内（```js…```）；两路合并后再挖掉，避免收尾 ``` 与后面的行内反引号误配。
  const fences = []
  for (const m of raw.matchAll(/```[\s\S]*?```/g)) fences.push({ start: m.index, end: m.index + m[0].length })
  for (const f of fenceRanges(raw)) fences.push({ start: f.start, end: f.end })
  const mergedFences = []
  for (const f of fences.sort((a, b) => a.start - b.start || a.end - b.end)) {
    const prev = mergedFences[mergedFences.length - 1]
    if (prev && f.start <= prev.end) prev.end = Math.max(prev.end, f.end)
    else mergedFences.push({ ...f })
  }
  for (const f of mergedFences) {
    ranges.push({ ...f, fence: true })
    for (let i = f.start; i < f.end; i++) chars[i] = ' '
  }
  const masked = chars.join('')
  for (const m of masked.matchAll(/`[^`\n]+`/g)) {
    ranges.push({ start: m.index, end: m.index + m[0].length, fence: false })
  }
  // 行内代码可能出现在围栏前面；后续按区间切分必须按起点排序并合并重叠。
  const sorted = ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged = []
  for (const r of sorted) {
    const prev = merged[merged.length - 1]
    if (prev && r.start <= prev.end) prev.end = Math.max(prev.end, r.end)
    else merged.push({ ...r })
  }
  return merged
}
export const insideCode = (code, start, end) => code.some((r) => start >= r.start && end <= r.end)

/** 跨聊天工具的发送前校验：代码示例不算指令，残缺/嵌套/跨气泡的语音标签不直接外发。 */
export function hasInvalidVoiceMarkup(text) {
  const raw = String(text || '')
  const code = codeRanges(raw)
  let masked = raw
  for (const r of [...code].sort((a, b) => b.start - a.start)) masked = masked.slice(0, r.start) + ' '.repeat(r.end - r.start) + masked.slice(r.end)
  let open = false
  for (const [token] of masked.matchAll(/<\/?voice\b[^>]*(?:>|$)|\|\|\|/gi)) {
    if (token === '|||') { if (open) return true }
    else if (token === '<voice>' && !open) open = true
    else if (token === '</voice>' && open) open = false
    else return true
  }
  return open
}

/** 只识别工具协议标签；普通的 <、|、HTML 和聊天控制标签不在这里处理。 */
export function toolTag (token) {
  let body = FULLWIDTH(stripZeroWidth(token)).slice(1).replace(/>$/, '').trim()
  if (!body) return null
  // 闭合标签可能是 </invoke>、</|DSML|invoke>、<|DSML|/invoke>：斜杠可能在前缀前或前缀后
  const closing = /^[|｜]*\s*\//.test(body) ||
    /^(?:(?:[|｜]\s*)+d\s*s\s*m\s*l(?=\s|[|｜]|$)\s*(?:[|｜]\s*)+)\s*\//i.test(body) ||
    /^antml\s*:\s*\//i.test(body)
  // 先去掉最前面的斜杠（</invoke>、</|DSML|invoke>），再剥 DSML / antml 前缀，最后再处理前缀后的多余斜杠。
  body = body.replace(/^[|｜]*\s*\/\s*/, '')
  const prefix = /^(?:(?:[|｜]\s*)+d\s*s\s*m\s*l(?=\s|[|｜]|$)\s*(?:[|｜]\s*)*|antml\s*:\s*)/i.exec(body)
  const hadPrefix = Boolean(prefix)
  if (hadPrefix) body = body.slice(prefix[0].length)
  body = body.replace(/^[|｜]*\s*\/\s*/, '').replace(/\/\s*$/, '') // </|DSML|/invoke> 这类多余斜杠；<tool_call/> 自闭合
  const compact = body.replace(/[\s\u3000]+/g, '')
  // 成对开始/结束标记：|tool_calls_begin|、<|tool▁calls▁begin|>、DSML 前缀版
  const boundary = /^(?:[|｜]+)?(tool(?:[▁_]*(?:calls?|outputs?|section))*)[▁_]*(begin|end)(?:[|｜]+)?$/i.exec(compact)
  if (boundary) return { key: boundary[1].toLowerCase().replace(/[▁_]/g, ''), closing: boundary[2].toLowerCase() === 'end' }
  if (/^[|｜]*tool[▁_]*sep[|｜]*$/i.test(compact)) return { key: 'toolsep', closing: true }
  const bare = compact.replace(/^[|｜]+|[|｜]+$/g, '')
  // 内部推理标记：begin_of_thought / end_of_thought / thinking / <|/thinking|>
  if (/^(?:begin[\s_-]*of[\s_-]*thought|end[\s_-]*of[\s_-]*thought)$/i.test(bare)) return { key: 'thinking', closing: /^end/i.test(bare) }
  if (/^think(?:ing)?$/i.test(bare)) return { key: 'thinking', closing }
  // 标签名内部可能被插了全角空格/换行（<in　voke>、<in\nvoke>）；去掉属性部分再认协议名
  const eq = body.indexOf('=')
  const head = FULLWIDTH(eq >= 0 ? body.slice(0, eq) : body).replace(/[\s\u3000_:-]+/g, '').toLowerCase()
  for (const name of [...PROTO_NAMES].sort((a, b) => b.length - a.length)) {
    if (!head.startsWith(name)) continue
    const rest = head.slice(name.length)
    if (!rest || PROTO_ATTRS.test(rest)) return { key: name, closing }
  }
  if (hadPrefix) return { key: 'protocol:' + compact.toLowerCase(), closing }
  return null
}

/** 单次线性括号扫描：只收集配平的 {…} / […] 区间（含单引号/双引号字符串边界）。 */
function balancedSpans (raw, maxLen) {
  const spans = []
  const stack = []
  let quote = ''
  let escaped = false
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (quote) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === quote) quote = ''
      else if (c === '\n' && quote === "'") quote = '' // 单引号不跨行，避免句子里的撇号吞掉后面
      continue
    }
    if ((c === '"' || c === "'") && stack.length > 0) { quote = c; continue }
    if (c === '{' || c === '[') { stack.push({ i, c }); continue }
    if (c === '}' || c === ']') {
      const top = stack.pop()
      if (!top) continue
      if ((c === '}' && top.c !== '{') || (c === ']' && top.c !== '[')) { stack.length = 0; continue }
      const span = { start: top.i, end: i + 1 }
      if (span.end - span.start <= maxLen) spans.push(span)
    }
  }
  return spans
}

/** 严格 JSON 不行时，容忍单引号 / 无引号 key / Python 的 True/False/None（模型常这么写调用）。 */
function parseJsonLoose (text) {
  try { return JSON.parse(text) } catch (error) {}
  let t = String(text)
  t = t.replace(/'((?:[^'\\]|\\.)*)'/g, (m, inner) => JSON.stringify(inner.replace(/\\'/g, "'")))
  t = t.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null')
  t = t.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
  try { return JSON.parse(t) } catch (error) { return null }
}

function isToolCallValue (v) {
  const toolName = (name) => typeof name === 'string' && /^[a-z][a-z0-9_.:-]*$/i.test(name)
  const isCall = (x) => x && typeof x === 'object' && !Array.isArray(x) && (
    (toolName(x.name) && Object.hasOwn(x, 'arguments') && Object.keys(x).every((k) => ['name', 'arguments', 'id', 'type'].includes(k))) ||
    (x.type === 'tool_use' && toolName(x.name) && Object.hasOwn(x, 'input')) ||
    (x.type === 'function' && isCall(x.function)) || isCall(x.function_call) ||
    (x.functionCall && toolName(x.functionCall.name) && Object.hasOwn(x.functionCall, 'args')) ||
    (Array.isArray(x.tool_calls) && x.tool_calls.length && x.tool_calls.every(isCall))
  )
  return Boolean(isCall(v)) || Boolean(Array.isArray(v) && v.length && v.every(isCall))
}

/** 解释/示例语境里，代码块或示例里的工具写法保留；其余照旧删除。 */
function rangeExempt (range, { explain, code, ownerPrivate, raw }) {
  const inCode = insideCode(code, range.start, range.end)
  const fenceOnly = /^\s*```[\s\S]*```\s*$/.test(raw)
  if (range.kind === 'tag') {
    if (inCode && (explain || (ownerPrivate && !fenceOnly))) return true
    // 解释句里提到的单个标签名（「在提示词里写 <invoke> 会怎样」）不当调用删
    if (!range.paired && explain && !inCode) return true
    return false
  }
  if (range.kind === 'json') return inCode ? (explain || (ownerPrivate && !fenceOnly)) : (explain && ownerPrivate)
  if (range.kind === 'generic') return inCode && (explain || ownerPrivate)
  if (range.kind === 'thinking') return inCode
  return false
}


/** 无标记思考的保守清洗：只删明确的思考标签/括号段、带元信息的标签行，以及「最终回答」前的推理开场。 */
function thinkingTextRanges (raw) {
  const found = []
  const add = (start, end) => { if (end > start) found.push({ start, end, kind: 'thinking', paired: true }) }

  // 【思考】…【/思考】、[analysis]…[/analysis] 这类显式块
  for (const m of raw.matchAll(/(?:【|\[)\s*(?:思考|分析|推理|内心|思路|thinking|analysis|reasoning)\s*(?:】|\])[\s\S]*?(?:【|\[)\s*\/\s*(?:思考|分析|推理|内心|思路|thinking|analysis|reasoning)\s*(?:】|\])/gi)) add(m.index, m.index + m[0].length)

  // （思考：…）/（分析：…）这类括号内心段
  for (const m of raw.matchAll(/[（(]\s*(?:思考|分析|推理|内心活动)\s*[：:][\s\S]{0,2000}?[）)]/g)) add(m.index, m.index + m[0].length)

  // 单独成行的「思考过程：/分析：…」；只在带元信息时删，避免误伤正常回答里的“分析：这个方案…”
  for (const m of raw.matchAll(/(^|\n)([ \t]*(?:\*\*)?(?:思考过程|分析过程|推理过程|思考|分析|推理|内心活动|内心|思路|回复策略|回答策略|意图分析|用户意图)\s*[：:][^\n]*)(?=\n|$)/g)) {
    const line = m[2]
    if (/(?:用户|对方|她|他|我|需要|先|然后|回复|回答|意图|情绪|场景|判断|想)/.test(line)) add(m.index + m[1].length, m.index + m[0].length)
  }

  // 结构化推理开场 + 「最终回答：」：只保留最终回答，前面有明确元信息才触发
  const final = /(?:^|\n)[ \t]*(?:最终回答|最终回复|最终答复|回复用户|答复)\s*[：:][ \t]*/i.exec(raw)
  if (final && final.index > 0) {
    const prefix = raw.slice(0, final.index)
    if (/(?:用户|对方|提问者|需要|让我|首先|接下来|分析|判断|回复|回答)/.test(prefix)) add(0, final.index + final[0].length)
  }

  // 「用户说…」+ 空行 + 正文：把纯推理开场段落去掉
  const meta = /^\s*(?:用户|对方|提问者)(?:说|问|想|希望|要求)[\s\S]{0,300}?(?:。|！|？)\s*\n\s*\n/.exec(raw)
  if (meta) add(0, meta[0].length)

  return found
}

/** 成对调用连同参数一起去掉；孤立开/闭标签、缺少 > 的尾片只去标记，保留旁边的正常话。 */
export function toolTextRanges (raw, { ownerPrivate = false } : ToolTextRangesOptions = {}) {
  const found = [] // { start, end, kind, paired }
  // 1) 协议标签：成对的连同中间参数一起删，孤立的只删标记；未闭合的内部推理整段吞掉
  const stack = []
  for (const match of raw.matchAll(/[<＜][^<>＜＞]*(?:[>＞]|(?=[<＜])|$)/g)) {
    const tag = toolTag(match[0])
    if (!tag) continue
    const range = { start: match.index, end: match.index + match[0].length, kind: 'tag', paired: false }
    found.push(range)
    if (tag.closing) {
      let hit = -1
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].key === tag.key) { hit = i; break }
      if (hit !== -1) {
        found.push({ start: stack[hit].start, end: range.end, kind: 'tag', paired: true })
        stack.splice(hit)
      }
    } else if (/[>＞]$/.test(match[0]) && !/[\/／]\s*[>＞]$/.test(match[0])) {
      stack.push({ key: tag.key, start: range.start })
    }
  }
  for (const open of stack) if (open.key === 'thinking') found.push({ start: open.start, end: raw.length, kind: 'tag', paired: true })

  // 2) JSON 调用对象：单次线性括号扫描 + 长度/预算上限，避免 O(n²)
  const budget = { chars: 300_000, parses: 400 }
  const parsed = []
  for (const span of balancedSpans(raw, 8000).sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (parsed.some((r) => span.start >= r.start && span.end <= r.end)) continue
    const slice = raw.slice(span.start, span.end)
    if (!/(?:name|arguments|tool_use|function_call|functionCall|tool_calls|input)/.test(slice)) continue
    if (budget.chars < slice.length || budget.parses <= 0) break
    budget.chars -= slice.length
    budget.parses--
    if (!isToolCallValue(parseJsonLoose(slice))) continue
    found.push({ start: span.start, end: span.end, kind: 'json', paired: true })
    parsed.push(span)
  }

  // 3) 只拦整段都是「调用工具 xxx(参数)」的输出，讨论工具的正常句子保留。
  const invocation = stripMarkdown(raw)
    .replace(/<\/?(?:voice|reply|at)\b[^>]*>/gi, '').replace(/\|\|\|/g, '').trim()
    .replace(/^[「“"']+|[」”"']+$/g, '')
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  const call = /^调用工具\s*[a-z][a-z0-9_.:-]*\s*\(/i.exec(invocation)
  if (call) {
    let depth = 1, quote = '', escaped = false
    for (let i = call[0].length; i < invocation.length; i++) {
      const c = invocation[i]
      if (quote) {
        if (escaped) escaped = false
        else if (c === '\\') escaped = true
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'") quote = c
      else if (c === '(') depth++
      else if (c === ')' && --depth === 0) {
        if (/^[。.!！]?$/.test(invocation.slice(i + 1).trim())) found.push({ start: 0, end: raw.length, kind: 'natural', paired: true })
        break
      }
    }
  }

  // 4) 通用下划线标签：只认 tool/param/invoke 类名（<x_1>、<snake_case> 这类正常文字不删）
  // 只认协议类名和本插件已知的工具名前缀（qq_/bili_/...），避免 <x_1>、<snake_case> 这类正常文字被误删。
  for (const match of raw.matchAll(/[<＜]\s*[\/／]?\s*(?:tool|function|invoke|param(?:eter)?|antml|dsml|arguments?|call|outputs?|results?|observations?|qq|bili|qzone|song|pet|memory|mood|sticker|diary|video|voice|contact|profile|purpose|speak|draw|image|send|get|set)[_:\s]+[a-z0-9_]+["＂]?\s*[>＞]/gi)) {
    if (toolTag(match[0])) continue // 已知协议标签已单独处理，这里只补通用下划线形式
    found.push({ start: match.index, end: match.index + match[0].length, kind: 'generic', paired: false })
  }

  found.push(...thinkingTextRanges(raw))

  // 5) 解释/示例语境豁免
  const explain = EXPLAIN_CONTEXT.test(raw)
  const code = codeRanges(raw)
  const ranges = found
    .filter((range) => !rangeExempt(range, { explain, code, ownerPrivate, raw }))
    .map(({ start, end }) => ({ start, end }))

  // 删除只包着调用的代码围栏，避免 JSON 被删后留下 ```json 发出去。
  for (const m of raw.matchAll(/```[a-z0-9_-]*\s*\n?([\s\S]*?)```/gi)) {
    const start = m.index + m[0].indexOf(m[1])
    if (ranges.some((r) => r.start >= start && r.end <= start + m[1].length) && !withoutToolRanges(raw, ranges.sort((a, b) => a.start - b.start || b.end - a.end), start, start + m[1].length).trim()) ranges.push({ start: m.index, end: m.index + m[0].length })
  }
  return ranges.sort((a, b) => a.start - b.start || b.end - a.end)
}

export function withoutToolRanges(raw, ranges, start = 0, end = raw.length) {
  let clean = '', last = start
  for (const range of ranges) {
    if (range.end <= last) continue
    if (range.start >= end) break
    if (range.start > last) clean += raw.slice(last, range.start)
    last = Math.min(end, range.end)
  }
  return clean + raw.slice(last, end)
}

/** 合并区间：排序后重叠/相接的合成一段，避免同一段文字被删两次。 */
export function mergeRanges (ranges) {
  const out = []
  for (const r of [...ranges].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out[out.length - 1]
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
    else out.push({ start: r.start, end: r.end })
  }
  return out
}

