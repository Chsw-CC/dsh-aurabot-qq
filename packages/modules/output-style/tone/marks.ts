// Adapted from dsh-fish-tone (MIT), see LICENSE in this directory.
import { mulberry32 } from './particles.ts'
import type { ToneStrength } from '../settings.ts'

export const MARKS = [
  { ch: '也', kind: 'relate', human: 3.4, ai: 2.87, why: '把对方拉进来：你也是' },
  { ch: '还', kind: 'relate', human: 3.37, ai: 3.22, why: '在已有的基础上再添一层' },
  { ch: '反正', kind: 'relate', human: 0.06, ai: 0.02, why: '不打算解释了，收口' },
  { ch: '好像', kind: 'hedge', human: 0.25, ai: 0.09, why: '不确定就说不确定' },
  { ch: '应该', kind: 'hedge', human: 0.41, ai: 0.08, why: '推断，不是断言' },
  { ch: '感觉', kind: 'hedge', human: 0.7, ai: 0.24, why: '标出这是感受不是结论' },
  { ch: '可能', kind: 'hedge', human: 0.53, ai: 0.17, why: '留个口子' },
  { ch: '估计', kind: 'hedge', human: 0.07, ai: 0.03, why: '猜，并且承认是猜' },

  { ch: '根本', kind: 'intensify', human: 0.15, ai: 0.03, why: '「根本不识字」—— 把描述改成吐槽' },
  { ch: '全都', kind: 'intensify', human: 0.04, ai: 0.0, why: '范围说满' },
  { ch: '简直', kind: 'intensify', human: 0.07, ai: 0.01, why: '夸张一步' },
  { ch: '特别', kind: 'intensify', human: 0.17, ai: 0.02, why: '程度往上抬一格' },
  { ch: '贼', kind: 'intensify', human: 0.07, ai: 0.0, why: '口语的极端程度' },
  { ch: '巨', kind: 'intensify', human: 0.09, ai: 0.0, why: '同上，更年轻' },
  { ch: '竟然', kind: 'intensify', human: 0.07, ai: 0.01, why: '反预期' },
  { ch: '到底', kind: 'intensify', human: 0.14, ai: 0.02, why: '问句里的追问' },
  { ch: '明明', kind: 'intensify', human: 0.08, ai: 0.02, why: '先摆事实再反驳' },
]

const OCCUPIED = /好像|估计|感觉|可能|大概|应该/

const TAKEN = /[也还就才都又倒]/

function clauses(text: string) {
  const out = []
  const re = /([^，。！？；\s]*)([，。！？；\s]+|$)/g
  for (const m of text.matchAll(re)) if (m[0]) out.push({ body: m[1], sep: m[2] })
  return out
}

const HEDGE_HEAD = /(挺|有点|很|太)/

const INTENSIFIED = /(根本|全都|简直|特别|贼|巨|非常|十分|极其)/

const NOT_PLAIN = /不(是|但|过|管|仅|同|少|断|久|光|如|乏|及|去|要|好)/

const VERB_BEFORE = /[分说看听数受弄搞用做想觉拿找算变长来去动忙够值爱恨怕差像要敢能会]$/

const QUAN_NOUN = /全(部|国|球|文|班|体|新|程|家|员|局|网|校|年|天|月)/

const QUAN_VERB = /全(?=[删改看用给扔换清跑丢忘写说吃拿做整是有在没])/

const BARE_ADJ = /(麻烦|别扭|怪|离谱|干|尴尬|抽象|蠢|傻|难|累|慢|快|贵|香|硬|假|好看|好听|好玩|好用)/

const HAS_DEGREE = /(挺|很|太|特别|贼|巨|非常|十分|极其|有点|有些|最|更|这么|那么)$/

const SLIGHT_HEAD = /(改|动|调|等|慢|快|轻|早|晚|多|少|长|短)/

export function scanMarks(text: string) {
  const src = String(text ?? '')
  const out = []
  for (const m of MARKS) {
    const n = [...src.matchAll(new RegExp(m.ch, 'g'))].length
    if (n) out.push({ ch: m.ch, kind: m.kind, count: n })
  }
  return out
}

export function markDensity(text: string) {
  const src = String(text ?? '')
  const chars = Math.max(1, src.length)
  let relate = 0
  let hedge = 0
  let intensify = 0
  for (const row of scanMarks(src)) {
    if (row.kind === 'relate') relate += row.count
    else if (row.kind === 'intensify') intensify += row.count
    else hedge += row.count
  }
  return {
    chars,
    relate: +((relate / chars) * 1000).toFixed(2),
    hedge: +((hedge / chars) * 1000).toFixed(2),
    intensify: +((intensify / chars) * 1000).toFixed(2),

    relateLine: 6.8,
    hedgeline: 2.0,
    intensifyLine: 0.9,
  }
}

const LEVELS = { off: 0, light: 0.3, normal: 0.55, max: 0.85 }

export function insertMarks(text: string, opts: {level?: ToneStrength; seed?: number; skip?: (line: string) => boolean} = {}) {
  const src = String(text ?? '')
  const rate = LEVELS[opts.level ?? 'light'] ?? 0
  const rng = mulberry32((Number.isFinite(opts.seed) ? opts.seed : 7) ^ 0x5f356495)
  const skip = opts.skip
  const lines = src.split('\n')

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (skip?.(line)) continue
    let rebuilt = ''
    for (const c of clauses(line)) {
      let body = c.body
      if (body.length >= 4 && rng() < rate) {

        const pron = /(我|你|咱|俺)(们)?(?=(?:试|用|写|看|觉得|以为|发现|跑|玩|弄|改|删|装|做|算|说|想|买|学|读|翻|遇到|踩|卡))/.exec(body)
        if (pron) {
          const at = pron.index + pron[0].length
          const word = rng() < 0.8 ? '也' : '还'
          if (TAKEN.test(body[at] ?? '')) { rebuilt += body + c.sep; continue }
          body = body.slice(0, at) + word + body.slice(at)

          rebuilt += body + c.sep
          continue
        }

        const h = HEDGE_HEAD.exec(body)
        if (h && h.index > 0 && !OCCUPIED.test(body)) {
          body = body.slice(0, h.index) + '好像' + body.slice(h.index)

          rebuilt += body + c.sep
          continue
        }

        if (!INTENSIFIED.test(body)) {

          const neg = /不/.exec(body)

          const dup = neg && body[neg.index + 1] === body[neg.index - 1]
          const inWord = neg && (VERB_BEFORE.test(body.slice(0, neg.index)) || body.slice(neg.index + 1, neg.index + 2) === '了')
          if (neg && !dup && !inWord && !NOT_PLAIN.test(body.slice(neg.index, neg.index + 2)) && body.length >= 6) {
            const word = rng() < 0.75 ? '根本' : '压根'

            let at = neg.index
            while (at > 0 && /[都也还就才又]/.test(body[at - 1])) at -= 1
            body = body.slice(0, at) + word + body.slice(at)

            rebuilt += body + c.sep
            continue
          }

          const quan = QUAN_VERB.exec(body)
          if (quan && !QUAN_NOUN.test(body.slice(quan.index, quan.index + 2))) {
            body = body.slice(0, quan.index + 1) + '都' + body.slice(quan.index + 1)

            rebuilt += body + c.sep
            continue
          }

          const xiang = /(?<!不)像(?=[\u4e00-\u9fff])(?!不)/.exec(body)
          if (xiang && xiang.index > 0) {
            body = body.slice(0, xiang.index) + '简直' + body.slice(xiang.index)

            rebuilt += body + c.sep
            continue
          }

          const deg = /(很|非常)/.exec(body)
          if (deg && deg.index > 0) {
            let word = ['特别', '贼', '巨'][Math.floor(rng() * 3)]
            if (word === '巨' && body.length < 10) word = '特别'
            body = body.slice(0, deg.index) + word + body.slice(deg.index + deg[0].length)

            rebuilt += body + c.sep
            continue
          }

          const adj = BARE_ADJ.exec(body)
          if (adj && adj.index > 0 && !HAS_DEGREE.test(body.slice(0, adj.index))) {
            const word = ['特别', '贼', '巨'][Math.floor(rng() * 3)]
            body = body.slice(0, adj.index) + word + body.slice(adj.index)

            rebuilt += body + c.sep
            continue
          }

          const bm = /不/.exec(body)
          const bmWord = bm && (VERB_BEFORE.test(body.slice(0, bm.index)) || body[bm.index + 1] === body[bm.index - 1])
          if (bm && !bmWord && bm.index >= 2 && !NOT_PLAIN.test(body.slice(bm.index, bm.index + 2))) {
            body = body.slice(0, bm.index) + '明明' + body.slice(bm.index)

          }
        }
      }
      rebuilt += body + c.sep
    }
    lines[li] = rebuilt
  }
  return lines.join('\n')
}
