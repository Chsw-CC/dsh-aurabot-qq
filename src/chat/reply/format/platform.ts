import type { BotLike } from '../../../types/adapter/bot.ts'
import type { TargetType } from '../../../types/core/target.ts'
import { standardMessageElements } from '../../../core/message/satori/satori.ts'

export function describeReplyDifferences(bot: BotLike | undefined, type: TargetType): string {
  if (!bot || bot.status !== 'online') return ''
  const missing = standardMessageElements.filter(([cap]) => !bot.supports(cap, type))
  const parts = []
  if (missing.length === standardMessageElements.length) {
    parts.push('当前会话不支持标准 Satori 消息元素。')
  } else if (
    missing.length === standardMessageElements.length - 1 &&
    missing.every(([cap]) => cap !== 'text')
  ) {
    parts.push('当前会话的标准 Satori 元素仅支持纯文本。请在 <message> 中直接写文字。')
  } else if (missing.length) {
    parts.push(
      '当前会话不支持以下 Satori 元素的原生效果：' +
        missing.map(([, tag]) => '<' + tag + '>').join('、') +
        '。',
    )
  }
  for (const [tag, spec] of Object.entries(bot.replyElements ?? {})) {
    const lines = [`<${tag}> ${spec.description}`]
    for (const [name, detail] of Object.entries(spec.attributes ?? {}))
      lines.push(`  ${name} — ${detail}`)
    if (spec.body) lines.push(spec.body)
    lines.push(spec.example)
    parts.push(lines.join('\n'))
  }
  if (bot.replyConstraints) parts.push(bot.replyConstraints)
  return parts.join('\n\n')
}
