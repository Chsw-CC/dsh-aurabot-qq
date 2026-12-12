import { tempV2Dir } from '../helpers/v2-data.js'
import { createPluginScope } from '../../src/core/module/context/scope.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Session } from '../../src/core/pipeline/session.ts'
import { Pipeline } from '../../src/core/pipeline/index.ts'
import { apply } from '../../packages/modules/asr/index.ts'
import { buildWav } from '../../src/core/message/media/wav.ts'
import { h, toText } from '../../src/core/message/element/element.ts'
import { hostCtx } from '../helpers/chat-facade.js'

test('语音归档并转写，拒绝越界文件和过期识别结果', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-asr-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    rmSync(root, { recursive: true, force: true })
  })
  const audio = buildWav(new Int16Array(400), 16000)
  let entered = 0,
    cleanup,
    hook
  const bot = { platform: 'mock', id: 'bot', selfId: 'self' }
  const stt = {
    resolve: (spec) => spec,
    transcribe: async (spec) => {
      assert.deepEqual(Buffer.from(spec.audio), audio)
      entered++
      return '明天是周五'
    },
  }
  const lifetime = new AbortController()
  const ctx = {
    root: { config: { voice: { asr: true }, local: {}, enabled: true } },
    config: { enabled: true },
    ...hostCtx(),
    scope: createPluginScope(lifetime.signal),
    bots: { get: () => bot },
    harness: { get: () => stt },
    logger: { debug() {} },
    provide() {},
    get() {},
    on: (name, fn) => {
      if (name === 'dispose') cleanup = fn
      else {
        assert.equal(name, 'before-parse')
        hook = fn
      }
    },
  }
  let command
  ctx.config.registerCommands = true
  ctx.command = (name) => {
    assert.equal(name, 'asr')
    return {
      alias() {
        return this
      },
      description() {
        return this
      },
      action(fn) {
        command = fn
      },
    }
  }
  const cleanupFns = []
  ctx.effect = (fn) => {
    cleanupFns.push(fn)
    cleanup = () => cleanupFns.forEach((f) => f())
  }
  apply(ctx)
  const draft = (url) => ({
    platform: bot.platform,
    botId: bot.id,
    type: 'private',
    userId: 'listener',
    elements: [h.voice(url)],
  })
  const url = 'data:audio/wav;base64,' + audio.toString('base64')
  const first = draft(url)
  await hook(first)
  const el = first.elements[0]
  assert.equal(el.children[0].type, 'translateVoice')
  assert.equal(toText(h.parse(h.stringify(el))), '明天是周五')
  assert.deepEqual(readFileSync(fileURLToPath(el.attrs.url)), audio)
  const sent = []
  const pipeline = new Pipeline()
  bot.sendPrivateMessage = async (_id, text) => {
    sent.push(text)
    return { messageId: '1' }
  }
  const session = new Session({ ...first, channelId: 'dm', bot, pipeline })
  pipeline.command('asr', (s) => command({ session: s }))
  await pipeline.dispatch(session.withContent('/asr'))
  const other = new Session({ ...first, channelId: 'dm', bot: { ...bot, id: 'other' }, pipeline })
  assert.equal((await pipeline.dispatch(other)).handled, false)
  assert.equal((await pipeline.dispatch(session)).handled, true)
  assert.deepEqual(sent, ['请在一分钟内发送一条语音。', '你是不是在说“明天是周五”？'])
  await hook(draft(el.attrs.url))
  assert.equal(readdirSync(join(root, 'media', 'voice')).length, 1)
  writeFileSync(join(root, 'outside.wav'), audio)
  const outside = draft(pathToFileURL(join(root, 'outside.wav')).href)
  await hook(outside)
  assert.match(toText(outside.elements), /未能识别/)
  assert.equal(entered, 2)
  ctx.root.config.voice.asr = false
  const disabled = draft(url)
  await hook(disabled)
  assert.deepEqual(disabled.elements, [h.voice(url)])
  ctx.root.config.voice.asr = true
  stt.transcribe = async () => {
    lifetime.abort()
    cleanup?.()
    return '已卸载的结果'
  }
  await hook(disabled)
  assert.deepEqual(disabled.elements, [h.voice(url)])
})
