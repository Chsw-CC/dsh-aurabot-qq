import { test } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { tempRoot } from '../../src/core/store/temp.ts'
import { tempV2Dir } from '../helpers/v2-data.js'
import {
  systemVoiceEngine,
  edgeAllowed,
  textToSpeech,
} from '../../packages/modules/voice/tts/index.ts'
import { apply, asPcmWav } from '../../packages/modules/voice/index.ts'
import { buildWav, parseWav } from '../../src/core/message/media/wav.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('系统语音兜底：Windows 用系统语音、macOS 用 say、其它平台没有', () => {
  assert.equal(systemVoiceEngine('win32'), 'windows')
  assert.equal(systemVoiceEngine('darwin'), 'say')
  assert.equal(systemVoiceEngine('linux'), '')
})

test('明确要系统语音时不再先试 edge（否则 macOS 会被 edge 截走）', () => {
  assert.equal(edgeAllowed('say'), false)
  assert.equal(edgeAllowed('windows'), false)
  assert.equal(edgeAllowed(''), true)
  assert.equal(edgeAllowed('volcano'), true)
})

function simulateSpeechProcess(t, platform, onSpawn) {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { ...descriptor, value: platform })
  const mock = t.mock.method(childProcess, 'spawn', (command, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    queueMicrotask(() => {
      const code = onSpawn(command, args, options)
      if (code) child.stderr.write('synthesis failed')
      child.emit('close', code)
    })
    return child
  })
  syncBuiltinESMExports()
  t.after(() => {
    mock.mock.restore()
    syncBuiltinESMExports()
    Object.defineProperty(process, 'platform', descriptor)
  })
}

test('自检：有系统语音就先用系统语音，并将单声道 16 kHz PCM 交给识别服务', async (t) => {
  const oldRoot = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = tempV2Dir(join(tmpdir(), 'aurabot-asr-test-'))
  const cache = tempRoot()
  t.after(() => {
    if (oldRoot === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = oldRoot
    cleanupDir(cache)
  })
  const calls = []
  simulateSpeechProcess(t, 'darwin', (command, args) => {
    calls.push(command)
    writeFileSync(args[1], buildWav(new Int16Array(3200).fill(73), 32000))
    return 0
  })
  const text = '系统语音自检'
  const routes = new Map()
  let audio
  const stt = {
    resolve(spec) {
      audio = spec.audio
      return spec
    },
    async transcribe(spec) {
      assert.equal(spec.audio, audio)
      return { text }
    },
  }
  apply({
    get() {},
    setInterval() {},
    provide() {},
    server: {
      get() {},
      post: (path, handler) => routes.set(path, handler),
      body: async (req) => req,
    },
    harness: { get: (name) => name === 'speechToText' && stt },
    python: { detect: () => assert.fail('系统自检不应探测 Edge') },
    root: { config: { local: {} } },
  })
  const result = await routes.get('/voice/asr-test')({ text })
  assert.deepEqual(calls, ['say'])
  assert.equal(result.ok, true)
  assert.equal(result.said, text)
  assert.equal(result.heard, text)
  assert.ok(audio instanceof Uint8Array)
  const wav = parseWav(Buffer.from(audio))
  assert.equal(wav.channels, 1)
  assert.equal(wav.rate, 16000)
  assert.equal(wav.data.length, 3200)
  assert.equal(wav.data.readInt16LE(0), 73)
})

test('PCM16 WAV 直接放行，不再调 ffmpeg', () => {
  const wav = buildWav(new Int16Array([0, 1, -1, 2]), 16000)
  assert.equal(asPcmWav('x.wav', wav), wav)
})

test('非 WAV（比如 edge 的 mp3）没有 ffmpeg 时给人话错误，不抛「不是 WAV」', () => {
  const mp3 = Buffer.from('ID3xxxx', 'ascii')
  const noFfmpeg = { findFfmpegFn: () => '' }
  assert.throws(
    () => asPcmWav('x.mp3', mp3, '', { ...noFfmpeg, platform: 'linux' }),
    /不是 PCM16 WAV.*ffmpeg/,
  )
  assert.throws(
    () => asPcmWav('x.mp3', mp3, '', { ...noFfmpeg, platform: 'darwin' }),
    /不是 PCM16 WAV.*ffmpeg/,
  )
})

test('非 WAV 有 ffmpeg 时真走转换：读回转换结果并清掉临时文件', async () => {
  const { mkdtempSync, writeFileSync, existsSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-asr-conv-'))
  const input = join(dir, 'in.mp3')
  writeFileSync(input, 'ID3xxxx')
  const wav = buildWav(new Int16Array([0, 1, -1, 2]), 16000)
  const runFn = (bin, args) => {
    writeFileSync(args.at(-1), wav)
    return { status: 0, stderr: '' }
  }
  try {
    const out = asPcmWav(input, Buffer.from('ID3xxxx'), '', {
      findFfmpegFn: () => '/fake/ffmpeg',
      runFn,
    })
    assert.deepEqual(out, wav)
    assert.equal(existsSync(join(dir, 'in.16k.wav')), false, '转换后的临时文件要清掉')
  } finally {
    cleanupDir(dir)
  }
})

test('转换失败时报清楚原因，不留下临时文件', async () => {
  const { mkdtempSync, writeFileSync, existsSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-asr-conv-'))
  const input = join(dir, 'in.mp3')
  writeFileSync(input, 'ID3xxxx')
  const runFn = () => ({ status: 1, stderr: 'Invalid data found when processing input' })
  try {
    assert.throws(
      () =>
        asPcmWav(input, Buffer.from('ID3xxxx'), '', { findFfmpegFn: () => '/fake/ffmpeg', runFn }),
      /音频转 WAV 失败.*Invalid data/,
    )
    assert.equal(existsSync(join(dir, 'in.16k.wav')), false)
  } finally {
    cleanupDir(dir)
  }
})

test('macOS say 调用把文本放在 -- 之后，避免正文被当成选项', async (t) => {
  const outDir = tempV2Dir(join(tmpdir(), 'aurabot-say-'))
  const previousVoice = process.env.AURABOT_SAY_VOICE
  t.after(() => {
    if (previousVoice === undefined) delete process.env.AURABOT_SAY_VOICE
    else process.env.AURABOT_SAY_VOICE = previousVoice
  })
  const calls = []
  simulateSpeechProcess(t, 'darwin', (command, args, options) => {
    calls.push({ command, args, shell: options.shell })
    writeFileSync(args[1], buildWav(new Int16Array(1024), 16000))
    return 0
  })
  const text = '--voice test\n第二行'
  for (const voice of ['', 'Test Voice']) {
    process.env.AURABOT_SAY_VOICE = voice
    const { engine, file } = await textToSpeech(text, { engine: 'say' }, null, null, { outDir })
    assert.equal(engine, 'say')
    assert.deepEqual(calls.shift(), {
      command: 'say',
      args: ['-o', file, '--data-format=LEI16@16000', ...(voice ? ['-v', voice] : []), '--', text],
      shell: undefined,
    })
  }
})

for (const [platform, engine] of [
  ['darwin', 'say'],
  ['win32', 'windows'],
]) {
  test(engine + ' 合成失败时拒绝并清理已经写入的部分音频', async (t) => {
    const outDir = tempV2Dir(join(tmpdir(), 'aurabot-failed-audio-'))
    let file
    simulateSpeechProcess(t, platform, (_command, args) => {
      file =
        platform === 'darwin'
          ? args[1]
          : args
              .at(-1)
              .match(/SetOutputToWaveFile\('((?:''|[^'])*)',\s*\$fmt\)/)[1]
              .replaceAll("''", "'")
      writeFileSync(file, buildWav(new Int16Array(1024), 16000))
      return 1
    })
    await assert.rejects(
      textToSpeech('部分音频', { engine }, null, null, { outDir }),
      /synthesis failed/,
    )
    assert.ok(file)
    assert.equal(existsSync(file), false)
  })
}
