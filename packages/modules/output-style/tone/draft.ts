import type { ToneSettings } from '../settings.ts'

export function tonePrompt(settings: ToneSettings): string {
  if (!settings.toneEnabled) return ''
  const strength = {
    light: '保留原来的节奏，偶尔用口语短句。',
    normal: '闲聊时多用短句，顺着对方上一句接话。',
    max: '闲聊时可以停顿、拆句、用自然的语气词，一句最多一个。',
  }[settings.strength]
  return `【去掉模型的人机味】${strength}先回答对方真正问的事，省去客服式开场和重复的小结。尊重当前人格和关系。用户要正式文稿时按指定文体。保留事实、数字、引文、限定词、代码、链接和消息元素。`
}
