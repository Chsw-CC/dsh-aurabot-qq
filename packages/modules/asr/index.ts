import { readFileSync } from 'node:fs'
import { resolve as probePath } from 'node:path'
import { ROOT } from '../../../src/core/support/util/root.ts'
import { isSandboxAccount } from '../../../src/core/config/owners.ts'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import { h } from '../../../src/core/message/element/element.ts'
import { dataDir } from '../../../src/core/store/index.ts'
import type { SessionLike } from '../../../src/types/core/session.ts'
import type { Element } from '../../../src/types/core/element.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { readAudio } from '../../../src/core/message/media/audio-input.ts'
import { asrConfigured, transcribeAudio } from './cloud.ts'
import { createRecognizer, type VoiceInput } from './recognize.ts'

export const name = '语音识别'
export const config = Schema.object({
  enabled: Schema.boolean().default(true).description('转写收到的语音消息'),
  registerCommands: Schema.boolean().default(false).title('注册 /asr 语音识别指令'),
})

interface Draft {
  platform: string
  botId: string
  type: string
  userId: string
  channelId: string
  messageId?: string
  elements: Element[]
}

export function apply(ctx: PluginContext) {
  const controller = new AbortController()
  ctx.effect(() => controller.abort())
  const media = dataDir('media')
  const service = createRecognizer(ctx, media, controller.signal)
  const resolve = (platform: string, botId: string, el: Element, messageId?: string) => {
    const source = ctx.get<{ open(el: Element, id?: string): VoiceInput }>('voice-source/' + JSON.stringify([platform, botId]))
    return source?.open(el, messageId) ?? { read: () => readAudio(String(el.attrs.url || el.attrs.src || ''), media) }
  }
  const asr = { ...service, resolve, configured: asrConfigured,
    cloud: (wav: Buffer, voice) => transcribeAudio(wav, voice, ctx.logger, { signal: controller.signal }) }
  ctx.provide('asr', asr)
  ctx.on('before-parse', async (draft: Draft) => {
    if (!service.active() || (!ctx.root.config.enabled && !isSandboxAccount(draft.platform, draft.botId)) || ctx.root.config.debug) return
    const bot = ctx.bots.get(draft.botId, draft.platform)
    if (!bot || bot.selfId === draft.userId || !ctx.chat.canReadMedia(bot, draft)) return
    const self = bot.selfId
    const current = () => service.active() && ctx.bots.get(draft.botId, draft.platform) === bot &&
      bot.selfId === self && (ctx.root.config.enabled || isSandboxAccount(draft.platform, draft.botId)) && !ctx.root.config.debug &&
      ctx.chat.canReadMedia(bot, draft)
    for (const el of draft.elements) {
      if (el.type !== 'voice' || !current()) continue
      const input = resolve(draft.platform, draft.botId, el, draft.messageId)
      const result = await service.recognize(input, false, current)
      if (!current()) return
      if (result.url) el.attrs.url = result.url
      el.children = [h('translateVoice', {}, [h.text(result.text || '[语音未能识别，内容可能有误]')])]
    }
  })
  if (ctx.config.registerCommands) {
    const waiting = new Map<string, ReturnType<typeof setTimeout>>()
    const keyOf = (s: SessionLike) => JSON.stringify([s.platform, s.bot.id, s.type, s.channelId, s.userId])
    ctx.effect(() => { for (const timer of waiting.values()) clearTimeout(timer); waiting.clear() })
    ctx.command('asr').alias('语音转文字').description('识别接下来发送的一条语音').action(async ({ session }) => {
      if (!service.active()) return session.send('请先开启语音识别。')
      const key = keyOf(session)
      clearTimeout(waiting.get(key))
      waiting.set(key, setTimeout(() => waiting.delete(key), 60000))
      await session.send('请在一分钟内发送一条语音。')
    })
    ctx.middleware(async (incoming, next) => {
      const session = incoming as unknown as SessionLike
      const key = keyOf(session)
      const timer = waiting.get(key)
      const voice = timer && session.elements.find(el => el.type === 'voice')
      if (!voice) return next()
      clearTimeout(timer)
      waiting.delete(key)
      const transcript = voice.children.find(el => el.type === 'translateVoice')?.children
        .filter(el => el.type === 'text').map(el => el.attrs.content).join('')
      await session.send(transcript && !transcript.startsWith('[语音未能识别') ? '你是不是在说“' + transcript + '”？' : '这条语音没有识别出文字。')
    })
  }
  return { ...asr, async testService() {
    const result = await service.recognize({ read: async () => readFileSync(probePath(ROOT, 'assets/service-probe.wav')) })
    if (!result.text.trim()) throw Error('测试语音没有得到转写文本。')
  } }
}
