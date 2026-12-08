// 解析一轮回复：拆气泡、认语音/表情/戳一戳/引用，并给出「她说过的话」的一行文本。

import { fromSatori } from '../../../core/message/satori/satori.ts'
import type { ReplyElements } from '../../../types/adapter/bot.ts'
import { select, toText } from '../../../core/message/element/element.ts'
import { fencedParts } from './code-fences.ts'
import { splitReplyMessages } from './messages.ts'
import { stripMoodTags } from './mood-tag.ts'
import { stripAffinityTags } from './affinity-tag.ts'
import { decodeEntities, parse } from '../../../core/message/element/parse.ts'
import { stripRetiredFaces, acceptsReplyElement, SILENCE, tidyPunctuation, stripToolText, cleanOutboundText, stripModelArtifacts, codeRanges, insideCode, isSilence, stripSilenceMarks, stripMarkdown } from './sanitize.ts'

/** 模型偶尔把协议标签写成中文参数语法（<参数 name="sticker">名字<参数>）；转成可解析标签。 */
function normalizeParamTags (text) {
  return String(text || '').replace(/[<＜]\s*参数\s+name\s*=\s*["'“”]?\s*(sticker|voice)\s*["'“”]?\s*[>＞]([\s\S]*?)[<＜]\s*\/?\s*参数\s*[>＞]/gi, (match, name, body) => {
    if (name.toLowerCase() === 'sticker') return `<sticker:${body.trim()}>`
    if (name.toLowerCase() === 'voice') return `<voice>${body.trim()}</voice>`
    return match
  })
}

/** 解析一轮回复；在拆气泡/语音前清洗，避免协议里的竖线被误作气泡分隔符。 */
export function parseReply(text, options) {
  const source = stripAffinityTags(stripMoodTags(stripRetiredFaces(String(text || ''))))
  const forwarded = options?.modelReply ? source : normalizeParamTags(source)
  // 模型偶尔把换行写成 HTML `<br>`：当真正的换行处理；代码示例里的字面量保留。
  const clean = cleanOutboundText(forwarded, options)
  const structured = /<message\b/i.test(clean)
  const cleaned = fencedParts(clean).map(({ value, code }) => code ? value
    : value.replace(/\S[\s\S]*\S|\S/, chunk => stripModelArtifacts(chunk, structured))).join('')
  const code = codeRanges(cleaned)
  const raw = options?.modelReply ? cleaned.trim() : cleaned.replace(/<br\s*\/?>/gi, (tag, offset) => insideCode(code, offset, offset + tag.length) ? tag : '\n').trim()
  if (isSilence(raw)) return { silent: true, items: [] }
  // 工具显式指定语音：仍经过同一份清洗，但正文不再当作媒体/气泡指令解析。
  if (options?.voice === true) {
    const speech = /<message\b/i.test(raw) ? splitReplyMessages(raw).map(({ body, framed }) => framed ? decodeEntities(body) : body).join('\n') : raw
    const value = stripSilenceMarks(stripMarkdown(tidyPunctuation(speech)))
    return { silent: !value, items: value ? [{ kind: 'voice', value }] : [] }
  }
  const items = []
  let replyTo = '' // 等着挂到下一条气泡上的「引用回复」编号
  const attach = (from) => {
    if (replyTo && items.length > from) {
      items[from].replyTo = replyTo
      replyTo = ''
    }
  }
  const bubbles = splitReplyMessages(raw, Boolean(options?.modelReply))
  for (const { body, framed } of bubbles) {
    const protectedCode = codeRanges(body)
    const declared: ReplyElements | undefined = options?.replyElements
    if (framed && (options?.modelReply || declared)) {
      const tree = parseReplyElements(body, protectedCode, declared)
      if (options?.modelReply || select(tree, el => Object.hasOwn(declared!, el.type)).length) {
        items.push(...modelMessageItems(tree))
        continue
      }
    }
    // Keep adapter-specific lookups (member IDs and the sticker library) in the existing delivery path.
    // Text-only delivery flattens inline styling without introducing another message.
    const inline = framed ? body.replace(/<\/?(?:text|b|strong|i|em|u|ins|s|del|sup|sub|p)\s*>/gi, (tag, offset) =>
      insideCode(protectedCode, offset, offset + tag.length) ? tag : /^<\/p/i.test(tag) ? '\n' : '') : body
    const inlineCode = inline === body ? protectedCode : codeRanges(inline)
    const part = inline.replace(/<(at|sticker)\s+(id|name)\s*=\s*(["'])([^"'<>]+)\3\s*\/>/gi,
      (tag, type, attribute, _quote, arg, offset) => {
        if (insideCode(inlineCode, offset, offset + tag.length) || attribute !== (type === 'at' ? 'id' : 'name')) return tag
        return '<' + type + ':' + arg + '>'
      })
    const partCode = part === inline ? inlineCode : codeRanges(part)
    // 依次切出 poke / reply / voice / sticker / markdown 图片，其余是文字
    const re = /<reply:\s*(\d+)\s*>|<voice>([\s\S]*?)<\/voice>|<sticker:([^>]+?)>(?:\s*<\/sticker>)?|!\[[^\]]*\]\(\s*([^)\s]+)\s*\)|\[表情[:：]\s*([^\]\n]+?)\s*\]|<text>([\s\S]*?)<\/text>|<file(?:\s+name\s*=\s*["']([^"']*)["'])?>([\s\S]*?)<\/file>|<quote\s+id\s*=\s*["']([^"'<>]+)["']\s*\/>|<(img|file)\s+(?:[^'"<>]|"[^"]*"|'[^']*')*\/>|<([\w:-]+)\b(?:[^'\"<>]|\"[^\"]*\"|'[^']*')*\/>/g
    let last = 0
    let m
    while ((m = re.exec(part)) !== null) {
      if (insideCode(partCode, m.index, re.lastIndex)) continue
      // In model replies an implicit text node cannot request a media action.
      if (options?.modelReply && (m[4] !== undefined || m[5] !== undefined)) continue
      if (m[11] && !(declared && Object.hasOwn(declared, m[11]))) continue
      let from = items.length
      pushText(items, part.slice(last, m.index), framed)
      attach(from)
      from = items.length
      if (m[11]) {
        items.push({ kind: 'elements', value: parse(m[0], type => acceptsReplyElement(type, declared)) })
      } else if (m[10] !== undefined) {
        const el = parse(m[0])[0]
        const url = String(el?.attrs.url ?? '')
        if (url) {
          if (m[10] === 'img') items.push({ kind: 'image', value: url })
          else items.push({ kind: 'file', value: url, name: String(el.attrs.title ?? el.attrs.name ?? '') })
        }
      } else if (m[9] !== undefined) {
        replyTo = 'id:' + decodeEntities(m[9])
      } else if (m[1] !== undefined) {
        replyTo = m[1]
      } else if (m[2] !== undefined) {
        const v = stripSilenceMarks(stripMarkdown(tidyPunctuation(m[2])))
        if (v) items.push({ kind: 'voice', value: v })
      } else if (m[3] !== undefined) {
        const v = m[3].trim()
        if (v) items.push({ kind: 'sticker', value: v })
      } else if (m[4] !== undefined) {
        items.push({ kind: 'image', value: m[4] })
      } else if (m[5] !== undefined) {
        // 模型常写成「[表情: 无语死鱼脸]」而不是 <sticker:…>：按表情名尝试匹配，匹配不到宁可不发，也不能把描述当文字发出去。
        const v = m[5].trim()
        if (v) items.push({ kind: 'sticker', value: v })
      } else if (m[6] !== undefined) {
        // <text> 只是「这段是文字」的显式写法，里面照常拆行。
        pushText(items, m[6], framed)
      } else if (m[8] !== undefined) {
        const file = m[8].trim()
        if (file) items.push({ kind: 'file', value: file, name: (m[7] || '').trim() })
      }
      attach(from)
      last = re.lastIndex
    }
    const from = items.length
    pushText(items, part.slice(last), framed)
    attach(from)
  }
  // 一轮最多引用一次，多的去掉（大多数时候正常发就好）
  let quoted = false
  for (const it of items) {
    if (!it.replyTo) continue
    if (quoted) delete it.replyTo
    quoted = true
  }
  if (items.length === 0) return { silent: true, items: [] }
  return { silent: false, items: bubbles.some(bubble => bubble.framed) ? items : capBubbles(items) }
}

function parseReplyElements(body: string, ranges: ReturnType<typeof codeRanges>, declared?: ReplyElements) {
  const markup = body.replace(/<[^<>]*>|[<>]/g, (tag, offset) => {
    if (insideCode(ranges, offset, offset + tag.length)) return tag.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    const legacy = /^<(at|reply|sticker):([^<>"]+)>$/i.exec(tag)
    if (legacy && !(declared && Object.hasOwn(declared, tag.slice(1, -1)))) {
      const attr = ['at', 'reply'].includes(legacy[1]) ? 'id' : 'name'
      return '<' + legacy[1] + ' ' + attr + '="' + legacy[2].trim() + '"/>'
    }
    return tag
  })
  return fromSatori(markup, type => acceptsReplyElement(type, declared))
}

function modelMessageItems(tree: ReturnType<typeof fromSatori>) {
  const items = []
  let elements = []
  let replyTo = ''
  function add(item) {
    if (replyTo) { item.replyTo = replyTo; replyTo = '' }
    items.push(item)
  }
  function flush() {
    if (!elements.length) return
    if (elements.every(el => el.type === 'text')) {
      const value = toText(elements)
      if (value.trim() && !isSilence(value)) add({ kind: 'text', value })
    } else add({ kind: 'elements', value: elements })
    elements = []
  }
  for (const el of tree) {
    if (el.type === 'quote' || el.type === 'reply') {
      flush()
      replyTo = (el.type === 'quote' ? 'id:' : '') + String(el.attrs.id || '')
    } else if ((el.type === 'sticker' && el.attrs.name)
      || (el.type === 'voice' && !el.attrs.url && el.children?.length)) {
      flush()
      add({ kind: el.type, value: String(el.attrs.name ?? el.attrs.id ?? toText(el.children || [])) })
    } else elements.push(el)
  }
  flush()
  return items
}

const MAX_BUBBLES = 5

/** 优先合并靠后的相邻文字，尽量收在 5 条内。媒体和新的引用各自保留位置。 */
function capBubbles(items) {
  let excess = items.filter(item => item.kind === 'text').length - MAX_BUBBLES
  if (excess <= 0) return items

  // 从后往前挑可以合并的边界，纯文字仍然先保留前四条。
  const joinPrevious = new Set()
  for (let i = items.length - 1; i > 0 && excess > 0; i--) {
    if (items[i].kind === 'text' && !items[i].replyTo && items[i - 1].kind === 'text') {
      joinPrevious.add(i)
      excess--
    }
  }
  const out = []
  for (let i = 0; i < items.length; i++) {
    const first = items[i]
    if (!joinPrevious.has(i + 1)) { out.push(first); continue }
    const lines = [first.value]
    while (joinPrevious.has(i + 1)) lines.push(items[++i].value)
    out.push({ ...first, value: lines.join('\n') })
  }
  return out
}

/**
 * 一段文字拆成几条气泡：真人打字是一行一条发出去的。
 * 有代码块、或者是长篇内容（比如帮主人查东西的结果）就整段发，不拆。
 */
export function splitLines(text) {
  const t = String(text || '').trim()
  if (!t) return []
  if (t.includes('```') || t.length > 240) return [t]
  const lines = t.split(/\n+/).map((s) => s.trim()).filter(Boolean)
  if (lines.length <= 1) return lines
  // 像列表 / 步骤的多行内容（一大半以数字或符号开头）也整段发
  const listy = lines.filter((l) => /^(\d+[.、)]|[-*•·])/.test(l)).length
  if (listy >= Math.ceil(lines.length / 2)) return [t]
  return lines
}

/**
 * 把这一轮真发出去的东西写成一行（聊天流水、记忆、下次交给她时「我说过什么」都看这行）。
 * 表情必须留名字：只写 `[sticker]` 的话，她事后认不出自己发的是哪一张——
 * 被说「乱贴表情」时连自查都做不到。
 */
export function itemsToLine(items, resolveSticker: (value?: unknown) => any = () => null) {
  return (items || [])
    .map((i) => {
      if (!i) return ''
      if (i.kind === 'elements') return i.value.map(el => el.type === 'text' ? el.attrs.content : '[' + el.type + ']').join('')
      if (i.kind === 'text' || i.kind === 'voice') return String(i.value ?? '')
    if (i.kind === 'file') return '[文件] ' + (i.name || i.value)
      if (i.kind === 'sticker') {
        const item = i.value && typeof i.value === 'object' ? i.value : resolveSticker(i.value)
        const name = item?.name || (item?.md5 ? String(item.md5).slice(0, 8) : '')
        return name ? `[表情：${name}]` : '[表情]'
      }
      return `[${i.kind}]`
    })
    .filter((s) => s !== '')
    .join(' ')
}

function pushText(items, s, framed: boolean) {
  // 写坏的引用标签、落单的 <text> 直接去掉；混在正文里的沉默标记也全部剥掉，整行只剩标记时按沉默跳过。
  const source = String(s || '')
  if (framed && /`{3,}|~{3,}/.test(source)) {
    const value = fencedParts(source).map(({ value, code }) => code ? decodeEntities(value)
      : value.replace(/\S[\s\S]*\S|\S/, chunk => decodeEntities(cleanText(chunk)))).join('').trim()
    if (value && !isSilence(value)) items.push({ kind: 'text', value })
    return
  }
  const t = cleanText(source)
  if (!t || isSilence(t)) return
  const lines = framed ? [decodeEntities(t)] : /```|~~~/.test(source) ? [t] : splitLines(t)
  for (const line of lines) if (!isSilence(line)) items.push({ kind: 'text', value: line })
}

function cleanText(s: string) {
  const raw = s.replace(/<\/?reply[^>]*>/g, '').replace(/<\/?text\s*>/gi, '')
  return stripSilenceMarks(stripMarkdown(tidyPunctuation(raw)))
}

/** 对方是不是明确要她发语音（「用语音说」「发个语音」「语音回我」……）。 */
export function wantsVoice(text) {
  const t = String(text || '')
  if (t.includes('不要语音') || t.includes('别发语音')) return false
  return /(用|发|来|给我|录)[^，。？！\n]{0,4}语音|语音[^，。？！\n]{0,4}(说|发|讲|回|念|唱)/.test(t)
}

/**
 * 发下一条之前停多久（毫秒）：按「打字速度」算——下一条越长停越久，再加一点随机抖动。
 * @param {string} [next] 下一条要发的内容
 */
export function bubbleDelay(next = '', rand = Math.random) {
  if (typeof next === 'function') { rand = next; next = '' }
  const len = String(next || '').length
  const typing = 350 + len * 110 // 大约每秒 9 个字
  return Math.round(Math.min(4500, Math.max(700, typing)) * (0.8 + rand() * 0.5))
}
