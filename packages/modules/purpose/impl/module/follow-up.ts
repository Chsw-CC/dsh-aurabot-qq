import { tokenSet } from '../engine/plan/materials.ts'

const closeTopic =
  /(?:不想|不要|不用|不必|别再?|不再|先不)(?:跟我|和我)?(?:再)?(?:说|讲|聊|谈|提|问)|不(?:聊|谈|说)(?:这个|这件事)?了|(?:说|聊|谈)到这里|换个话题/
const reportedOutcome =
  /(?:很|挺|蛮|非常|特别|一切|比较)顺利|(?:已经|终于)(?:结束|通过|完成|取消)|(?:通过|结束|取消|完成|落选|过关|搞定)了|(?:有|出了)结果了/
const stillOpen = /[?？]|如果|希望|但|不过|不知道|还没|不太|并不|仍然|担心|紧张/
const pointsBack = /这(?:个|事|件事|话题)|刚才的/
const common = new Set([
  '今天',
  '明天',
  '昨天',
  '现在',
  '刚刚',
  '刚才',
  '这个',
  '那个',
  '事情',
  '后来',
  '一下',
  '有点',
  '已经',
  '怎么',
  '时候',
  '主人',
  '自己',
  '想问',
  '知道',
  '还是',
  '就是',
  '这件',
  '件事',
  '好了',
  '感觉',
  '关于',
  '再说',
  '我们',
  '我的',
  '你的',
  '他的',
  '第一',
  '一次',
  '一个',
  '真的',
  '有个',
  '这次',
  '有些',
])

export function followUpStatus(
  lines: { at?: number; role: string; text: string }[],
  topic: string,
  origin: number,
  now = Date.now(),
) {
  if (!topic) return
  // A shared question ending or the word “结果” is not evidence of a shared event.
  const subjectWords = (text: string) =>
    tokenSet(text.replace(/想知道|怎么样|怎么了|结果|顺利|情况|近况|感受|有没有|还好吗/g, ' '))
  const words = subjectWords(topic)
  const related = (text: string) =>
    [...subjectWords(text)].some((word) => !common.has(word) && words.has(word))
  let status: 'declined' | 'answered' | 'asked' | undefined
  for (const [i, line] of lines.entries()) {
    if (!line.at || line.at < origin || line.at > now) continue
    if (
      line.role === 'assistant' &&
      related(line.text) &&
      /[？?]|怎么样|如何|顺利吗/.test(line.text)
    ) {
      status ??= 'asked'
      continue
    }
    if (line.role !== 'user') continue
    if (closeTopic.test(line.text)) {
      if (
        /今天/.test(line.text) &&
        new Date(line.at).toDateString() !== new Date(now).toDateString()
      )
        continue
      const previous = lines[i - 1]
      if (related(line.text) || (pointsBack.test(line.text) && previous && related(previous.text)))
        status = 'declined'
    } else if (related(line.text)) {
      if (reportedOutcome.test(line.text) && !stillOpen.test(line.text)) status ??= 'answered'
      else status = undefined
    }
  }
  return status
}

type SocialLine = { at?: number; role: string; text: string }

// Remove only a standalone salutation or a clearly delimited opener. “早上好像”
// and “早知道” are ordinary sentences, and quotes may contain someone else's words.
const greeting =
  /^\s*(?:主人[，,、～~ ]*)?(?:(?:早上好|早安|早[呀啊哇喵])(?:[呀啊喵哦哇啦]*)(?=$|[～~！!，,。. …\s])|早(?=[～~！!。. …\s]*$))[～~！!，,。. …\s]*/u
function withoutGreeting(input: string): string {
  let rest = input
  // Preserve message framing and rich content in every subsequent bubble.
  while (rest) {
    const frame = /^(\s*<message>)([\s\S]*?)(<\/message>)/i.exec(rest)
    const body = frame?.[2] ?? rest
    const match = greeting.exec(body)
    if (!match) return rest
    const kept = body.slice(match[0].length)
    if (!frame) return kept
    const after = rest.slice(frame[0].length)
    if (kept) return frame[1] + kept + frame[3] + after
    rest = after.trimStart()
  }
  return ''
}

export function greetedToday(
  lines: SocialLine[],
  scheduledAt: number,
  now: number,
  lastInbound = 0,
) {
  const start = new Date(scheduledAt)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  const within = (at: number) => at >= start.getTime() && at < end.getTime() && at <= now
  return (
    within(lastInbound) ||
    lines.some(
      (line) =>
        within(line.at ?? 0) &&
        (line.role === 'user' ||
          (line.role === 'assistant' && greeting.test(line.text.replace(/<[^>]+>/g, '')))),
    )
  )
}

export function pendingSocialText(
  lines: SocialLine[],
  text: string,
  origin = 0,
  now = Date.now(),
  lastInbound = 0,
) {
  const remaining = greetedToday(lines, now, now, lastInbound) ? withoutGreeting(text) : text
  if (!remaining) return ''
  const status = followUpStatus(lines, remaining, origin, now)
  if (status === 'declined' || (origin && (status === 'answered' || status === 'asked'))) return ''
  return remaining
}
