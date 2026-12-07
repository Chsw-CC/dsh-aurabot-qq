import { applyTone, isStructuralLine } from './particles.ts'
import { repair } from './grammar.ts'
import { insertMarks } from './marks.ts'
import { thin } from './structures.ts'
import { assess } from './judge.ts'
import type { ToneSettings } from '../settings.ts'

export const maxDraftLength = 6000

// Keep structured output and quoted material intact across every transformation.
function protectedLine(line: string) {
  return isStructuralLine(line) || /[`<>]|\*\*|__|!?\[[^\]]*\]\(|https?:\/\/|[a-z]:[\\/]|\/[\w.-]+\/|--[\w-]+|@[\w-]+|\d|[「」『』“”]/i.test(line)
}

export function rewriteDraft(text: string, settings: ToneSettings): string {
  if (text.length > maxDraftLength) throw new Error(`草稿最多 ${maxDraftLength} 字`)
  let fence = ''
  return text.split(/(\r?\n)/).map((line, index) => {
    if (index % 2) return line
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker && !fence) { fence = marker; return line }
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = ''
      return line
    }
    if (!/\p{Script=Han}/u.test(line) || protectedLine(line)) return line
    const seed = settings.seed + index / 2
    let draft = applyTone(line, { strength: settings.strength, seed })
    if (settings.grammar) draft = repair(draft, { seed })
    if (settings.marks !== 'off') draft = insertMarks(draft, { level: settings.marks, seed })
    return assess(draft).band === 'template' ? thin(draft) : draft
  }).join('')
}

export function tonePrompt(settings: ToneSettings): string {
  if (!settings.toneEnabled) return ''
  const strength = { light: '保留原来的节奏，偶尔用口语短句。', normal: '闲聊时多用短句，顺着对方上一句接话。', max: '闲聊时可以停顿、拆句、用自然的语气词，一句最多一个。' }[settings.strength]
  return `【去掉模型的人机味】${strength}先回答对方真正问的事，省去客服式开场和重复的小结。尊重当前人格和关系。用户要正式文稿时按指定文体。保留事实、数字、引文、限定词、代码、链接和消息元素。需要检查中文闲聊草稿时可用 aura-tool-fish_judge 或 aura-tool-fish_tone，采用改写前核对原意。`
}
