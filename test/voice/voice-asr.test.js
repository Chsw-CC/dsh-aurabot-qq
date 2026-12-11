import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize, publicConfig, mergeFromPanel } from '../../src/core/config/index.ts'
import {
  asrConfigured,
  asrSettings,
  transcribeAudio,
  ASR_PRESETS,
} from '../../packages/modules/asr/cloud.ts'
import { buildWav } from '../../src/core/message/media/wav.ts'

const log = { info() {}, warn() {}, debug() {} }
const wav = () => buildWav(new Int16Array(24000), 24000)

test('默认使用魔搭社区；选硅基只填 Key 就能用预置地址和模型', () => {
  const empty = normalize({})
  assert.deepEqual(empty.voice.asrApi, {
    provider: 'modelscope',
    modelscopeToken: '',
    baseUrl: '',
    model: '',
    apiKey: '',
    language: '',
    prefer: 'platform',
  })
  assert.equal(asrConfigured(empty.voice), true)

  const cfg = normalize({ voice: { asrApi: { provider: 'siliconflow', apiKey: 'sk-asr' } } })
  const s = asrSettings(cfg.voice)
  assert.equal(s.baseUrl, ASR_PRESETS.siliconflow.baseUrl)
  assert.equal(s.model, ASR_PRESETS.siliconflow.model)
  assert.equal(s.apiKey, 'sk-asr')
  assert.equal(asrConfigured(cfg.voice), true)

  const custom = normalize({ voice: { asrApi: { provider: 'custom' } } })
  assert.equal(asrConfigured(custom.voice), false, '自定义服务必须填地址和模型')
})

test('密钥在面板不回显，保存时保留；显式清空才清掉', () => {
  const cfg = normalize({ voice: { asrApi: { provider: 'openai', apiKey: 'sk-secret' } } })
  const pub = publicConfig(cfg)
  assert.equal(pub.voice.asrApi.apiKey, '')
  assert.equal(pub.voice.asrApi.apiKeySet, true)
  assert.equal(JSON.stringify(pub).includes('sk-secret'), false)
  assert.equal(mergeFromPanel(cfg, pub).voice.asrApi.apiKey, 'sk-secret')
  assert.equal(mergeFromPanel(cfg, { voice: { asrApi: { apiKey: null } } }).voice.asrApi.apiKey, '')
})

test('运行时默认值：地址/模型留空用预置，prefer 乱写回 platform', () => {
  const cfg = normalize({
    voice: { asrApi: { provider: 'openai', baseUrl: '', model: '', prefer: '乱写' } },
  })
  const s = asrSettings(cfg.voice)
  assert.equal(s.baseUrl, 'https://api.openai.com/v1')
  assert.equal(s.model, 'whisper-1')
  assert.equal(s.prefer, 'platform')
})

test('服务地址误填完整 /audio/transcriptions 时自动去掉，不会拼成双路径 404', async () => {
  const calls = []
  const fake = async (url) => {
    calls.push(url)
    return { ok: true, text: async () => JSON.stringify({ text: '好' }) }
  }
  const cfg = normalize({
    voice: {
      asrApi: {
        provider: 'custom',
        baseUrl: 'https://api.siliconflow.cn/v1/audio/transcriptions',
        model: 'XingChenAGI/XingChenASR-V3.2-Ultra',
        apiKey: 'sk-asr',
      },
    },
  })
  assert.equal(asrSettings(cfg.voice).baseUrl, 'https://api.siliconflow.cn/v1')
  const text = await transcribeAudio(wav(), cfg.voice, log, { fetchImpl: fake })
  assert.equal(text, '好')
  assert.equal(calls[0], 'https://api.siliconflow.cn/v1/audio/transcriptions')
})

test('multipart 上传 wav，取回 text；带 Authorization', async () => {
  const calls = []
  const fake = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, text: async () => JSON.stringify({ text: '今天想吃白米饭。' }) }
  }
  const cfg = normalize({ voice: { asrApi: { provider: 'siliconflow', apiKey: 'sk-asr' } } })
  const text = await transcribeAudio(wav(), cfg.voice, log, { fetchImpl: fake })
  assert.equal(text, '今天想吃白米饭。')
  assert.equal(calls[0].url, 'https://api.siliconflow.cn/v1/audio/transcriptions')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-asr')
  assert.ok(calls[0].init.body instanceof FormData)
  assert.equal(calls[0].init.body.get('model'), 'FunAudioLLM/SenseVoiceSmall')
  assert.ok(calls[0].init.body.get('file') instanceof Blob)
})

test('没密钥也能用；HTTP 失败报状态但不泄露密钥', async () => {
  const cfg = normalize({
    voice: {
      asrApi: { provider: 'custom', baseUrl: 'http://127.0.0.1:8000/v1', model: 'whisper-1' },
    },
  })
  let seen
  const ok = await transcribeAudio(wav(), cfg.voice, log, {
    fetchImpl: async (url, init) => {
      seen = init
      return { ok: true, text: async () => '{"text":"嗯"}' }
    },
  })
  assert.equal(ok, '嗯')
  assert.equal(seen.headers.Authorization, undefined, '本地服务不该硬塞 Bearer')

  const cfg2 = normalize({ voice: { asrApi: { provider: 'siliconflow', apiKey: 'sk-secret' } } })
  await assert.rejects(
    transcribeAudio(wav(), cfg2.voice, log, {
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        text: async () => '{"message":"bad key"}',
      }),
    }),
    (error) => /HTTP 401/.test(error.message) && !error.message.includes('sk-secret'),
  )
})

test('没配置或空音频时给人话，不发请求', async () => {
  let calls = 0
  const fake = async () => {
    calls++
    return { ok: true, text: async () => '{"text":"x"}' }
  }
  await assert.rejects(
    transcribeAudio(wav(), normalize({ voice: { asrApi: { provider: '' } } }).voice, log, {
      fetchImpl: fake,
    }),
    /没配置云端识别/,
  )
  const cfg = normalize({ voice: { asrApi: { provider: 'siliconflow', apiKey: 'k' } } })
  await assert.rejects(
    transcribeAudio(Buffer.alloc(0), cfg.voice, log, { fetchImpl: fake }),
    /没有音频/,
  )
  assert.equal(calls, 0)
})

test('社区转写调用 Gradio 上传和队列，仅向魔搭发送 Token', async () => {
  for (const [provider, token, fail, hosts] of [
    ['modelscope', 'secret', false, ['modelscope']],
    ['modelscope', 'secret', true, ['modelscope', 'huggingface']],
    ['modelscope', '', false, ['huggingface']],
    ['huggingface', 'unused', false, ['huggingface']],
  ]) {
    const voice = normalize({
      voice: { asrApi: { provider, modelscopeToken: token, language: 'zh' } },
    }).voice
    const uploads = []
    const fetchImpl = async (url, init) => {
      const ms = new URL(url).host === 'studio-iic-sensevoice.api-inference.modelscope.net'
      assert.equal(init.headers.get('authorization'), ms ? 'Bearer secret' : null)
      const path = new URL(url).pathname.replace(ms ? /^$/ : /^\/gradio_api/, '')
      if (path === '/upload') {
        uploads.push(ms ? 'modelscope' : 'huggingface')
        assert.ok(init.body.get('files') instanceof Blob)
        if (ms && fail) return new Response(null, { status: 403 })
        return Response.json(['/uploaded/voice.wav'])
      }
      if (path === '/call/model_inference') {
        const [file, language] = JSON.parse(init.body).data
        assert.equal(file.path, '/uploaded/voice.wav')
        assert.equal(file.meta._type, 'gradio.FileData')
        assert.equal(language, 'zh')
        return Response.json({ event_id: 'abc' })
      }
      assert.equal(path, '/call/model_inference/abc')
      return new Response('event: heartbeat\ndata: null\n\nevent: complete\ndata: ["听清了。"]\n\n')
    }
    assert.equal(await transcribeAudio(wav(), voice, log, { fetchImpl }), '听清了。')
    assert.deepEqual(uploads, hosts)
  }
})

test('面板隐藏魔搭 Token，保存脱敏配置时保留原值', () => {
  const cfg = normalize({ voice: { asrApi: { modelscopeToken: 'secret-ms-example' } } })
  const pub = publicConfig(cfg)
  assert.equal(pub.voice.asrApi.modelscopeTokenSet, true)
  assert.equal(JSON.stringify(pub).includes('secret-ms-example'), false)
  assert.equal(mergeFromPanel(cfg, pub).voice.asrApi.modelscopeToken, 'secret-ms-example')
})

test('参考音频面板接口读取所选的本地文件并通过 Hugging Face 转写，保留原有识别配置', async (t) => {
  const { apply } = await import('../../packages/modules/voice/index.ts')
  const { fileURLToPath } = await import('node:url')
  const config = normalize({})
  const calls = []
  let transcribe
  apply(
    {
      root: { config },
      get: (id) =>
        id === 'asr'
          ? {
              cloud: (audio, voice) => {
                calls.push([audio.toString('ascii', 0, 4), voice.asrApi.provider])
                return '测试字幕'
              },
            }
          : null,
      on: (event, fn) => {
        if (event === 'dispose') t.after(fn)
      },
      setInterval() {},
      provide() {},
      server: {
        get() {},
        body: async (req) => req,
        post(path, fn, options) {
          if (path === '/voice/transcribe-file') {
            assert.equal(options.access, 'panel')
            transcribe = fn
          }
        },
      },
    },
    {},
  )
  const path = fileURLToPath(new URL('../../data/assets/service-probe.wav', import.meta.url))
  assert.deepEqual(await transcribe({ path }), { ok: true, text: '测试字幕' })
  assert.deepEqual(calls, [['RIFF', 'huggingface']])
  assert.equal(config.voice.asrApi.provider, 'modelscope')
  assert.equal((await transcribe({ path: path + '.txt' })).ok, false)
})
