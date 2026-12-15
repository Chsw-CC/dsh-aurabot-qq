import { createPluginScope } from '../../src/core/module/context/scope.ts'
import { test } from 'node:test'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { bundleAdapters } from '../../scripts/bundle-adapters.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { decode } from 'silk-wasm'
import { buildWav } from '../../src/core/message/media/wav.ts'
import { h } from '../../src/core/message/element/element.ts'
import { resolveVoice, needsVoiceResolve } from '../../src/core/message/element/voice-element.ts'
import { silkCodec } from '../../packages/internal/silk/index.ts'
import { prepareVoice, qqVoiceData, silkVoice } from '../../packages/adapters/qq/voice.ts'
import { QQOfficialBot } from '../../packages/adapters/qq/qq-official/src/bot.ts'
import { recordFile } from '../../packages/adapters/qq/onebot-v11/src/voice.ts'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'

test('独立 QQ 和 OneBot 包的 SILK Worker 可运行，托管网关不携带 Worker', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aurabot-codec-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }))
  await bundleAdapters(fileURLToPath(new URL('../../', import.meta.url)), dir)
  const file = (name) => join(dir, '@aurabot-plugin', name, 'codec.mjs')
  await assert.rejects(readFile(file('adapter-onebot-notrainmeow')), { code: 'ENOENT' })
  const audio = buildWav(new Int16Array(2400), 24000)
  for (const name of ['adapter-qq-official', 'adapter-onebot']) {
    const worker = new Worker(file(name), {
      workerData: { operation: 'encode', audio, rate: 0 },
      execArgv: [],
    })
    const [result] = await once(worker, 'message')
    assert.equal(Buffer.from(result.data).toString('ascii', 1, 10), '#!SILK_V3')
  }
})

test('真实音频编码、缓存、私聊和群语音上传以及 OneBot 的录音段', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aurabot-silk-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const ctx = {
    root: { config: {} },
    scope: createPluginScope(new AbortController().signal),
    tempDir: (name) => join(dir, name),
  }
  const codec = silkCodec(ctx)
  assert.equal(silkCodec(ctx), codec)
  const input = join(dir, 'tone.wav')
  const wav = buildWav(
    Array.from({ length: 24000 }, (_, i) => Math.round(8000 * Math.sin(i * 0.1))),
    24000,
  )
  await writeFile(input, wav)
  const output = await codec.transfer(input)
  assert.ok(isAbsolute(output))
  assert.equal(await codec.transfer(input), output)
  assert.equal(await codec.transfer(output), output)
  await assert.rejects(codec.transfer('relative.wav'), /绝对路径/)
  const silk = await readFile(output)
  assert.equal(silk[0], 2)
  assert.equal(silk.toString('ascii', 1, 10), '#!SILK_V3')
  assert.equal(typeof codec, 'object')
  assert.equal(codec.isWav(wav), true)
  assert.equal(codec.getWavFileInfo(wav).fmt.sampleRate, 24000)
  const encoded = await codec.encode(wav, 0)
  assert.deepEqual(Buffer.from(encoded.data), silk)
  assert.equal(codec.isSilk(encoded.data), true)
  assert.equal(codec.getDuration(encoded.data), encoded.duration)
  const decoded = await codec.decode(encoded.data, 24000)
  const pcm = await decode(silk, 24000)
  assert.deepEqual(decoded, pcm)
  assert.ok(Math.abs(pcm.duration - 1000) <= 40, '解码时长应接近输入的一秒音频')
  assert.ok(pcm.data.some((byte) => byte !== 0))
  const voiceData = (source) => qqVoiceData(ctx, silkVoice(source))
  const xml = '<silk><voice>base64://' + wav.toString('base64') + '</voice></silk>'
  assert.deepEqual(h.parse(xml), [silkVoice('base64://' + wav.toString('base64'))])
  assert.equal(needsVoiceResolve(h.parse(xml)), false)
  const [explicit] = await resolveVoice(xml, () => assert.fail('文件地址不应送入 TTS'))
  assert.equal(await qqVoiceData(ctx, explicit), silk.toString('base64'))
  const expected = silk.toString('base64')
  assert.equal(await voiceData('base64://' + wav.toString('base64')), expected)
  const downloads = []
  const ready = await prepareVoice(
    { ...ctx, media: { download: async () => wav } },
    silkVoice('https://example.org/test.wav'),
    (remove) => downloads.push(remove),
  )
  assert.match(h.stringify(ready), /^<silk>file:\/\/\/.*\.silk<\/silk>$/)
  assert.equal(downloads.length, 1)
  await downloads[0]()
  const original = wav.toString('base64')
  const managed = {
    root: ctx.root,
    media: { download: t.mock.fn(async () => wav) },
    tempDir: ctx.tempDir,
  }
  for (const source of [input, 'base64://' + original, 'data:audio/wav;base64,' + original, 'https://example.org/sample.wav'])
  {
    let cleanup
    const url = await recordFile(managed, source, 'notrainmeow', (remove) => { cleanup = remove })
    assert.match(url, /^file:.*\.wav$/)
    assert.deepEqual(await readFile(new URL(url)), wav)
    await cleanup?.()
  }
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
    recordFile: (file) => recordFile(ctx, file, 'external'),
  })
  onebot.markOnline()
  for (const message of [
    xml,
    '<voice>base64://' + original + '</voice>',
    [{ type: 'record', data: { file: input } }],
    [{ type: 'voice', attrs: { url: input } }],
  ]) {
    await onebot.sendPrivateMessage('2', message)
    assert.equal(sent.at(-1).message[0].data.file, 'base64://' + expected)
  }
  const native = new OneBotBot({
    selfId: '1',
    isConnected: () => true,
    call: async (_, body) => {
      const url = new URL(body.message[0].data.file)
      assert.equal(url.protocol, 'file:')
      assert.deepEqual(await readFile(url), wav)
      sent.push(url)
      if (sent.at(-2) instanceof URL) throw Error('Probe failed')
    },
    recordFile: (file, release) => recordFile(managed, file, 'notrainmeow', release),
  })
  native.markOnline()
  await native.sendMessage('2', xml)
  await assert.rejects(readFile(sent.at(-1)), { code: 'ENOENT' })
  await assert.rejects(native.sendMessage('2', '<voice>https://example.org/sample.wav</voice>'), /Probe failed/)
  await assert.rejects(readFile(sent.at(-1)), { code: 'ENOENT' })
  assert.deepEqual(await readFile(input), wav)
})
