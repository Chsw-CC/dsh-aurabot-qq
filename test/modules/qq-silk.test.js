import { createPluginScope } from '../../src/core/module/context/scope.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { decode } from 'silk-wasm'
import { buildWav } from '../../src/core/message/media/wav.ts'
import { ServiceRegistry } from '../../src/core/service/registry.ts'
import { apply } from '../../packages/modules/silk/index.ts'
import { qqVoiceData } from '../../packages/adapters/qq/voice.ts'
import { QQOfficialBot } from '../../packages/adapters/qq/qq-official/src/bot.ts'
import { recordFile } from '../../packages/adapters/qq/onebot-v11/src/voice.ts'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'

test('真实音频编码、缓存、私聊和群语音上传以及 OneBot 的录音段', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aurabot-silk-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const services = new ServiceRegistry()
  const ctx = {
    root: { config: {} },
    scope: createPluginScope(new AbortController().signal),
    tempDir: (name) => join(dir, name),
    provide: (name, service) => services.provide(name, service, 'silk'),
    get silk() {
      return services.get('silk')
    },
  }
  const plugin = apply(ctx)
  await plugin.testService()
  const input = join(dir, 'tone.wav')
  const wav = buildWav(
    Array.from({ length: 24000 }, (_, i) => Math.round(8000 * Math.sin(i * 0.1))),
    24000,
  )
  await writeFile(input, wav)
  const output = await ctx.silk.transfer(input)
  assert.ok(isAbsolute(output))
  assert.equal(await ctx.silk.transfer(input), output)
  assert.equal(await ctx.silk.transfer(output), output)
  await assert.rejects(ctx.silk.transfer('relative.wav'), /绝对路径/)
  const silk = await readFile(output)
  assert.equal(silk[0], 2)
  assert.equal(silk.toString('ascii', 1, 10), '#!SILK_V3')
  assert.equal(typeof ctx.silk, 'object')
  assert.equal(ctx.silk.isWav(wav), true)
  assert.equal(ctx.silk.getWavFileInfo(wav).fmt.sampleRate, 24000)
  const encoded = await ctx.silk.encode(wav, 0)
  assert.deepEqual(Buffer.from(encoded.data), silk)
  assert.equal(ctx.silk.isSilk(encoded.data), true)
  assert.equal(ctx.silk.getDuration(encoded.data), encoded.duration)
  const decoded = await ctx.silk.decode(encoded.data, 24000)
  const pcm = await decode(silk, 24000)
  assert.deepEqual(decoded, pcm)
  assert.ok(Math.abs(pcm.duration - 1000) <= 40, '解码时长应接近输入的一秒音频')
  assert.ok(pcm.data.some((byte) => byte !== 0))
  const voiceData = (source) => qqVoiceData(ctx, source)
  const expected = silk.toString('base64')
  assert.equal(await voiceData('base64://' + wav.toString('base64')), expected)
  const original = wav.toString('base64')
  const managed = {
    root: ctx.root,
    media: { download: t.mock.fn(async () => wav) },
    silk: { transfer: () => assert.fail('托管网关不应预先转成 SILK') },
  }
  for (const source of [input, 'base64://' + original, 'data:audio/wav;base64,' + original, 'https://example.org/sample.wav'])
    assert.equal(await recordFile(managed, source, 'notrainmeow'), 'base64://' + original)
  assert.equal(await recordFile(ctx, input, 'external'), 'base64://' + expected)
  assert.equal(await recordFile(ctx, 'opaque-id', 'notrainmeow'), 'opaque-id')
  assert.equal(managed.media.download.mock.callCount(), 1)
  await assert.rejects(recordFile(managed, 'base64://', 'notrainmeow'), /音频为空/)
  const sent = []
  const api = {
    async request(method, path, body) {
      sent.push({ method, path, body })
      return path.endsWith('/files') ? { file_info: 'voice-info' } : { id: 'sent' }
    },
  }
  const bot = new QQOfficialBot({ api, voiceData })
  bot.markOnline()
  for (const [send, dest] of [
    ['sendPrivateMessage', 'users'],
    ['sendMessage', 'groups'],
  ]) {
    sent.length = 0
    await bot[send]('target', [{ type: 'voice', attrs: { file: input } }], { replyTo: dest })
    assert.deepEqual(sent, [
      {
        method: 'POST',
        path: '/v2/' + dest + '/target/files',
        body: { file_type: 3, file_data: expected, srv_send_msg: false },
      },
      {
        method: 'POST',
        path: '/v2/' + dest + '/target/messages',
        body: { msg_type: 7, media: { file_info: 'voice-info' }, msg_id: dest, msg_seq: 1 },
      },
    ])
  }
  const onebot = new OneBotBot({
    selfId: '1',
    isConnected: () => true,
    call: async (_, body) => sent.push(body),
    recordFile: async (file) => 'base64://' + (await voiceData(file)),
  })
  onebot.markOnline()
  for (const message of [
    [{ type: 'record', data: { file: input } }],
    [{ type: 'voice', attrs: { url: input } }],
  ]) {
    await onebot.sendPrivateMessage('2', message)
    assert.equal(sent.at(-1).message[0].data.file, 'base64://' + expected)
  }
})
