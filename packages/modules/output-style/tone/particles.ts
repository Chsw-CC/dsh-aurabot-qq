// Adapted from dsh-fish-tone (MIT), see LICENSE in this directory.
import type { ToneStrength } from '../settings.ts'
const LEVELS = {
  off: { tail: 0, hesFirst: 0, hesOther: 0, filler: 0 },
  light: { tail: 0.15, hesFirst: 0.4, hesOther: 0.03, filler: 0 },
  normal: { tail: 0.32, hesFirst: 0.7, hesOther: 0.08, filler: 0.12 },
  max: { tail: 0.55, hesFirst: 0.9, hesOther: 0.15, filler: 0.35 },
}

const PARTICLES = [

  { ch: '啊', weight: 4 },
  { ch: '啦', weight: 1 },
  { ch: '嘛', weight: 1, ok: (s) => !WH_WORD.test(s) },
  { ch: '吧', weight: 2, ok: (s) => !WH_WORD.test(s) && isSuggestion(s) },
]

const WH_WORD = /(什么|怎么|怎样|咋|哪|谁|为啥|为什么|多少|几|干嘛|何时)/

const SUGGEST_HEAD = /^\s*(那就|就这样|先|不如|要不|还是|干脆|直接|咱|建议|不妨|再|快)/
const SUGGEST_TAIL = /(一下|看看|试试|想想|再说|加油)$/

export function isSuggestion(sentence: string) {
  const s = String(sentence ?? '').replace(TRAILING_EMOJI, '').trim()
  return SUGGEST_HEAD.test(s) || SUGGEST_TAIL.test(s)
}

const ADJ_TAIL = new Set([...'好对行差快慢大小多少难易累忙怪冷热香甜苦远近高低久早晚真假强弱'])

const DEGREE = /(挺|很|蛮|特别|非常|太|真|有点|够|最|更)/

const ADJ_TAIL_WORDS = new Set([
  '麻烦', '好看', '好听', '好玩', '好吃', '好用', '舒服', '离谱', '抽象',
  '恶心', '省事', '靠谱', '闹心', '上头', '带感', '漂亮', '干净', '简单',
  '复杂', '稳定', '流畅', '粗糙', '无聊', '有意思', '没意思',
])

function canTakeDe(s) {
  if (!ADJ_TAIL.has(s[s.length - 1]) && !ADJ_TAIL_WORDS.has(s.slice(-2))) return false
  if (!DEGREE.test(s)) return false
  if (/比|不如/.test(s)) return false
  if (s.includes('的')) return false
  return true
}

function tailCandidates(body) {
  const s = String(body).replace(TRAILING_EMOJI, '').trim()
  const out = []
  for (const p of PARTICLES) {
    if (p.ok && !p.ok(s)) continue
    for (let i = 0; i < (p.weight ?? 1); i++) out.push(p.ch)
  }
  if (canTakeDe(s)) out.push('的', '的', '的', '的')
  return out
}

const HESITATIONS = ['嗯……', '呃，', '……', '这个，']

const FILLERS = ['反正也差不多', '大概就这么个意思', '说不太清']

const ALREADY_SOFT = new Set([...'吧的啦嘛啊呀哦呢么吗呗'])

const STRUCTURAL = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|\||>|```|~~~)/

const LOOKS_LIKE_CODE = /^\s*(\$|\.{0,2}\/|~\/|[A-Za-z]:\\|npm |pnpm |git |node |python|uv )/

const PROTECTED_SPAN = /(```|~~~|`[^`]+`|https?:\/\/\S+|\/[\w.-]+\/[\w./-]+|--[\w-]{2,}|@[A-Za-z0-9_-]+)/

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff]/

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function splitSentences(line: string) {
  const out = []
  const re = /([^。！？!?…；;]*)([。！？!?…；;]+|$)/g
  let m
  while ((m = re.exec(line)) !== null) {
    if (m[0] === '') break
    out.push({ body: m[1], sep: m[2] })
  }
  return out
}

export function isStructuralLine(line: string) {
  return STRUCTURAL.test(line) || LOOKS_LIKE_CODE.test(line)
}

const TRAILING_EMOJI = /(\[[^\]]{1,12}\]|\([^)]{1,12}\)|（[^）]{1,12}）|[´｀ω･∇^_]{2,})$/

export function canTakeParticle(sentence: string) {
  const raw = (sentence ?? '').trim()
  const s = raw.replace(TRAILING_EMOJI, '').trim()
  if (s.length < 4) return false
  if (!CJK.test(s)) return false
  if (PROTECTED_SPAN.test(s)) return false
  const last = s[s.length - 1]
  if (ALREADY_SOFT.has(last)) return false
  if ('：:，,、；;（(【[「'.includes(last)) return false
  if (/[\dA-Za-z]/.test(last)) return false
  return true
}

export function applyTone(text: string, opts: {strength?: ToneStrength; seed?: number; protect?: boolean} = {}) {
  const strength = opts.strength ?? 'light'
  const level = LEVELS[strength] ?? LEVELS.light
  const seed = Number.isFinite(opts.seed) ? opts.seed : 7
  const protect = opts.protect !== false
  const rng = mulberry32(seed)

  const src = String(text ?? '')
  if (!src.trim() || strength === 'off') {
    return src
  }

  const lines = src.split('\n')
  const units = []
  const perLine = []

  let inFence = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    const structural = protect && (inFence || isStructuralLine(line))
    const parts = structural ? [] : splitSentences(line)
    const slice = []
    for (let j = 0; j < parts.length; j++) {
      const u = { body: parts[j].body, sep: parts[j].sep, tail: null, hes: null, filler: null }
      units.push(u)
      slice.push(u)
    }
    perLine.push(structural ? null : slice)
  }

  if (units.length === 0) return src

  const shortText = src.length < 40

  const eligible = units.map((u) => canTakeParticle(u.body))

  const hesEligible = units.map((u) => {
    const body = u.body.trim()
    return body.length >= 4 && CJK.test(body) && !PROTECTED_SPAN.test(body) && !/[：:]$/.test(body)
  })

  let prevTail = false
  for (let i = 0; i < units.length; i++) {
    if (!eligible[i]) { prevTail = false; continue }
    const p = level.tail + (prevTail ? 0.25 : 0)
    if (rng() < p) {
      const cands = tailCandidates(units[i].body)
      units[i].tail = cands[Math.floor(rng() * cands.length)]
      prevTail = true
    } else {
      prevTail = false
    }
  }

  let nextHes = false
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i]
    if (!hesEligible[i]) { nextHes = false; continue }
    let p = i === 0 ? level.hesFirst : level.hesOther
    if (shortText) p *= 0.4
    if (nextHes) p += 0.2
    if (level.filler > 0 && u.body.length >= 12 && rng() < level.filler) {
      u.filler = FILLERS[Math.floor(rng() * FILLERS.length)]
    }
    if (rng() < p) {
      const hes = HESITATIONS[Math.floor(rng() * HESITATIONS.length)]

      const bare = hes.replace(/[，,…]/g, '')
      if (!u.body.trim().startsWith(bare)) {
        u.hes = hes
        nextHes = true
      } else {
        nextHes = false
      }
    } else {
      nextHes = false
    }
  }

  const outLines = lines.slice()
  for (let i = 0; i < perLine.length; i++) {
    const slice = perLine[i]
    if (!slice || slice.length === 0) continue
    let rebuilt = ''
    for (const u of slice) {
      let body = u.body
      if (u.hes) body = u.hes + body.replace(/^\s+/, '')
      if (u.filler) {
        const trimmed = body.replace(/\s+$/, '')
        const m = TRAILING_EMOJI.exec(trimmed)
        body = m ? trimmed.slice(0, m.index).replace(/[，,]$/, '') + '，' + u.filler + m[0] : trimmed + '，' + u.filler
      }
      if (u.tail) {
        const trimmed = body.replace(/\s+$/, '')
        const m = TRAILING_EMOJI.exec(trimmed)
        body = m ? trimmed.slice(0, m.index) + u.tail + m[0] : trimmed + u.tail
      }
      rebuilt += body + u.sep
    }
    outLines[i] = rebuilt
  }

  return outLines.join('\n')
}
