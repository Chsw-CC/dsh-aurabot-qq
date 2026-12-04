// Adapted from dsh-fish-tone (MIT), see LICENSE in this directory.
import { mulberry32 } from './particles.ts'
export const FRAMES = {
  typo: { name: '输入法手滑', desc: '同音字上屏、的地得混用' },
  speed: { name: '手速重复', desc: '同一个字/标点连打两次' },
  tone: { name: '语气加载', desc: '语气词、副词堆叠' },
  format: { name: '格式混用', desc: '中文里夹英文标点' },
  formal: { name: '书面语病', desc: '成分残缺、结构杂糅、成分赘余' },
}

const HOMOPHONES = {
  做为: '作为',
  因该: '应该',
  即然: '既然',
  必竟: '毕竟',
  象这样: '像这样',
}

const REDUNDANT = {
  再次重申: '重申',
  重新再来: '再来',
  唯一仅有: '唯一',
  各自分别: '各自',
  互相彼此: '互相',
  彻底根除: '根除',
  多次反复: '多次',
  提前预支: '预支',
  过分溺爱: '溺爱',
}

const CN_PUNCT = { ',': '，', ';': '；', ':': '：', '.': '。' }

interface GrammarRule {
  id: string
  frame: keyof typeof FRAMES
  severity: 'minor' | 'major'
  note: string
  pattern: RegExp
  runAware?: boolean
  fix?: (...matches: string[]) => string
}

const RULES: GrammarRule[] = [

  {
    id: 'typo-homophone',
    frame: 'typo',
    severity: 'minor',
    note: '同音字上屏',

    pattern: /(做为|因该|即然|必竟|象这样)/g,
    fix: (_m, w) => HOMOPHONES[w] ?? w,
  },
  {
    id: 'de-di',
    frame: 'typo',
    severity: 'minor',
    note: '状语后面该用「地」',
    pattern: /(慢慢|认真|仔细|好好|安静|悄悄|努力|主动|开心|高兴|随便)的(?=[\u4e00-\u9fff])/g,
    fix: (_m, w) => `${w}地`,
  },
  {
    id: 'de-de',
    frame: 'typo',
    severity: 'minor',
    note: '补语前面该用「得」',
    pattern: /(跑|走|做|说|看|听|写|吃|睡|玩|笑|哭|长|变|飞|唱|讲|画|弄|搞|整|来|去)的(很|太|真|特别|好|快|慢|多|少)/g,
    fix: (_m, v, adv) => `${v}得${adv}`,
  },

  {
    id: 'dup-adverb',
    frame: 'tone',
    severity: 'minor',
    note: '副词重复',
    pattern: /(很|非常|特别|挺|太|超级|十分)\1+/g,
    fix: (_m, p) => p,
  },

  {
    id: 'dup-punct',
    frame: 'speed',
    severity: 'major',
    note: '标点连打（。。/，，）',

    pattern: /([，。；：])\1+/g,
    fix: (_m, p) => p,
  },
  {
    id: 'dup-func',
    frame: 'speed',
    severity: 'minor',
    note: '虚词/代词连打',
    runAware: true,

    pattern: /(我|你|他|她|它|这|那|是|不|就|都|也|很|太|在|有|和|的|了)\1(?!\1)/g,
    fix: (_m, p) => p,
  },

  {
    id: 'dup-particle',
    frame: 'tone',
    severity: 'minor',
    note: '语气词叠用',
    runAware: true,
    pattern: /([的吧啦嘛啊呀哦了呢诶欸])\1(?!\1)/g,
    fix: (_m, p) => p,
  },

  {
    id: 'mixed-punct',
    frame: 'format',
    severity: 'minor',
    note: '中文里夹了英文标点',

    pattern: /([\u4e00-\u9fff])([,;:]|\.(?!\.))/g,
    fix: (_m, ch, p) => `${ch}${CN_PUNCT[p] ?? p}`,
  },

  {
    id: 'through-make',
    frame: 'formal',
    severity: 'major',
    note: '「通过…使…」缺主语',
    pattern: /(通过|经过|由于)([^，。]{2,18}?)使(得)?/g,

    fix: (_m, _prep, mid, de) => `${mid}使${de ?? ''}`,
  },
  {
    id: 'double-negative',
    frame: 'formal',
    severity: 'major',
    note: '「防止…不…」把意思说反了',
    pattern: /(防止|避免|杜绝|切忌|以免|以防)([^，。！？的]{0,8}?)不(?!小心)(再|会|要|能)/g,
    fix: (_m, verb, mid, tail) => `${verb}${mid}${tail}`,
  },
  {
    id: 'measure-people',
    frame: 'formal',
    severity: 'major',
    note: '量词和「们」打架',
    pattern: /一(个|位|名)([^，。儿]{0,3}?)们/g,
    fix: (_m, _q, noun) => `这些${noun}`,
  },
  {
    id: 'measure-plural',
    frame: 'formal',
    severity: 'minor',
    note: '「很多/几个」已经表复数了，不用再加「们」',
    pattern: /(很多|好多|几个|数个|一群)([^，。]{0,4}?)们/g,
    fix: (_m, q, noun) => `${q}${noun}`,
  },
  {
    id: 'reason-blend',
    frame: 'formal',
    severity: 'major',
    note: '「原因是…造成的」句式杂糅',
    pattern: /(原因是|根源是|是因为)([^，。！？]{1,24}?)(造成的|所导致|引起的)/g,
    fix: (_m, head, mid) => `${head}${mid}`,
  },
  {
    id: 'blend-basis',
    frame: 'formal',
    severity: 'major',
    note: '「本着…为原则」句式杂糅',
    pattern: /(本着|根据|按照|基于)([^，。]{1,16}?)(为原则|为宗旨|为基础)/g,
    fix: (_m, _prep, mid, tail) => `以${mid}${tail}`,
  },
  {
    id: 'redundant-approx',
    frame: 'formal',
    severity: 'minor',
    note: '「约…左右」同义反复',
    pattern: /(大约|约|将近|差不多)([^，。]{0,8}?)(左右|上下)/g,
    fix: (_m, head, mid) => `${head}${mid}`,
  },
  {
    id: 'redundant-prep',
    frame: 'formal',
    severity: 'minor',
    note: '介词冗余（涉及到/来自于/付诸于）',
    pattern: /(涉及|来自|付诸|见诸|截至|诉诸|莅临)(于|到)/g,
    fix: (_m, verb) => verb,
  },
  {
    id: 'redundant-synonym',
    frame: 'formal',
    severity: 'minor',
    note: '同义堆叠（再次重申/彻底根除）',
    pattern: /(再次重申|重新再来|唯一仅有|各自分别|互相彼此|彻底根除|多次反复|提前预支|过分溺爱)/g,
    fix: (_m, w) => REDUNDANT[w] ?? w,
  },
  {
    id: 'degree-absolute',
    frame: 'formal',
    severity: 'minor',
    note: '程度副词撞上绝对词（非常太…）',
    pattern: /(非常|特别|十分|极其)太/g,
    fix: () => '太',
  },
]

const PROTECT_PATTERNS = [
  /```[\s\S]*?```/g,
  /~~~[\s\S]*?~~~/g,
  /`[^`\n]+`/g,
  /https?:\/\/[^\s)>\]]+/g,
  /(?:^|\s)(?:\.{0,2}\/|~\/)[\w./-]+/g,
  /--[a-z][\w-]*/g,
  /[ \t]*(?:#{1,6}[ \t]|\|)[^\n]*/g,
]

function protectedRanges(src) {
  const out = []
  for (const re of PROTECT_PATTERNS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(src)) !== null) {
      if (m[0] === '') { re.lastIndex += 1; continue }
      out.push({ start: m.index, end: m.index + m[0].length })
    }
  }
  return out
}

export function scan(text: string, opts: {protect?: boolean} = {}) {
  const src = String(text ?? '')
  const ranges = opts.protect === false ? [] : protectedRanges(src)
  const inRange = (a, b) => ranges.some((r) => a < r.end && b > r.start)
  const hits = []
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0
    let m
    while ((m = rule.pattern.exec(src)) !== null) {
      if (m[0] === '') { rule.pattern.lastIndex += 1; continue }
      if (ranges.length && inRange(m.index, m.index + m[0].length)) continue

      if (rule.runAware && m.index > 0 && src[m.index - 1] === m[0][0]) continue
      hits.push({
        rule: rule.id,
        frame: rule.frame,
        severity: rule.severity,
        note: rule.note,
        start: m.index,
        end: m.index + m[0].length,
        text: m[0],
        fix: rule.fix ? m.slice() : null,
        fixable: typeof rule.fix === 'function',
      })
    }
  }

  hits.sort((a, b) => a.start - b.start || (a.severity === 'major' ? -1 : 1))
  const out = []
  let lastEnd = -1
  for (const h of hits) {
    if (h.start < lastEnd) continue
    out.push(h)
    lastEnd = Math.max(lastEnd, h.end)
  }
  return out
}

export function budgetFor(chars: number) {
  const n = Math.max(0, Math.floor(chars))
  return {
    minor: n >= 300 ? Math.max(1, Math.floor(n / 800)) : 0,
    major: Math.floor(n / 2000),
  }
}

export function countSentences(text: string) {
  const parts = String(text ?? '').split(/[。！？…]+/).filter((s) => s.trim().length > 0)
  return Math.max(1, parts.length)
}

function applyFix(src, hit) {
  if (!hit.fix) return src
  const [match, ...groups] = hit.fix
  const rule = RULES.find((r) => r.id === hit.rule)
  if (!rule || typeof rule.fix !== 'function') return src
  const replacement = rule.fix(match, ...groups)
  return src.slice(0, hit.start) + replacement + src.slice(hit.end)
}

function sentenceIndexOf(text: string, pos) {
  let n = 0
  for (let i = 0; i < pos && i < text.length; i++) {
    if ('。！？…'.includes(text[i])) n += 1
  }
  return n
}

export function repair(text: string, opts: {seed?: number; keepRate?: number; protect?: boolean} = {}) {
  const seed = Number.isFinite(opts.seed) ? opts.seed : 7
  const keepRate = Number.isFinite(opts.keepRate) ? opts.keepRate : 0.1
  const rng = mulberry32(seed ^ 0x5f3759df)

  let src = String(text ?? '')
  const found = scan(src, { protect: opts.protect })
  const budget = budgetFor(src.length)
  const sentences = countSentences(src)
  const maxDirtySentences = Math.max(1, Math.floor(sentences * 0.4)) // 最多 40% 的句子带病

  const wanted = []
  for (const hit of found) {
    const keepProb = hit.severity === 'major' ? keepRate * 0.4 : keepRate
    if (rng() < keepProb) wanted.push(hit)
  }

  wanted.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'minor' ? -1 : 1))
  const kept = []
  const dirtySentences = new Set()
  let keptMinor = 0
  let keptMajor = 0
  for (const hit of wanted) {
    const sIdx = sentenceIndexOf(src, hit.start)
    if (hit.severity === 'major') {
      if (keptMajor >= budget.major) continue
      keptMajor += 1
    } else {
      if (keptMinor >= budget.minor) continue
      keptMinor += 1
    }

    const inSentence = kept.filter((k) => sentenceIndexOf(src, k.start) === sIdx).length
    if (inSentence >= 2) continue
    if (!dirtySentences.has(sIdx) && dirtySentences.size >= maxDirtySentences) continue
    dirtySentences.add(sIdx)
    kept.push(hit)
  }

  const keptKeys = new Set(kept.map((k) => `${k.start}:${k.end}`))
  for (let i = found.length - 1; i >= 0; i--) {
    const hit = found[i]
    if (keptKeys.has(`${hit.start}:${hit.end}`)) continue
    src = applyFix(src, hit)
  }

  return src
}
