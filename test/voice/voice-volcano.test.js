import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'

const dataDir = mkdtempSync(join(tmpdir(), 'aurabot-volcano-'))
process.env.AURABOT_DATA_DIR = dataDir

const hits = []
let respond = () => {}
const server = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    hits.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: Buffer.concat(chunks).toString('utf8'),
    })
    respond(res)
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

process.env.AURABOT_VOLCANO_URL = `http://127.0.0.1:${server.address().port}/tts`

const { volcanoSynth, volcanoResourceFor } = await import(
  '../../packages/modules/voice/tts/index.ts'
)
const { VOLCANO_VOICES } = await import('../../packages/modules/voice/tts/volcano-voices.ts')
const { normalize, publicConfig, mergeFromPanel, DEFAULTS } = await import(
  '../../src/core/config/index.ts'
)

const mp3 = Buffer.alloc(900, 0x55)
mp3.write('ID3', 0, 'ascii')
const b64 = mp3.toString('base64')

const stream = () =>
  [
    JSON.stringify({ header: { code: 0, message: '' }, data: b64.slice(0, 300) }),
    JSON.stringify({ header: { code: 0, message: '' }, data: b64.slice(300) }),
    JSON.stringify({ header: { code: 20000000, message: 'ok' } }),
  ].join('')

after(() => {
  server.close()
  cleanupDir(dataDir)
})

const conf = (extra = {}) => ({
  apiKey: 'sk-test-key',
  voiceType: 'zh_female_vv_uranus_bigtts',
  ...extra,
})

test('2.0 音色：Key 走 X-Api-Key，模型版本自动配 2.0，语速换算成 v3 的百分比', async () => {
  hits.length = 0
  respond = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(stream())
  }

  const file = await volcanoSynth('你好呀', conf({ speedRatio: 1.2 }))
  assert.equal(readFileSync(file).length, mp3.length, '流式那几段要拼成完整文件')

  const h = hits[0]
  assert.equal(h.method, 'POST')
  assert.equal(h.headers['x-api-key'], 'sk-test-key')
  assert.equal(h.headers['x-api-resource-id'], 'seed-tts-2.0')
  assert.ok(h.headers['x-api-request-id'], '要带 X-Api-Request-Id')
  const body = JSON.parse(h.body)
  assert.equal(body.req_params.text, '你好呀')
  assert.equal(body.req_params.speaker, 'zh_female_vv_uranus_bigtts')
  assert.equal(body.req_params.audio_params.format, 'mp3')
  assert.equal(body.req_params.audio_params.speech_rate, 20)
})

test('1.0 音色不写 resourceId 也能自己认成 seed-tts-1.0', async () => {
  hits.length = 0
  respond = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(stream())
  }
  await volcanoSynth('你好', conf({ voiceType: 'zh_female_qinqienvsheng_moon_bigtts' }))
  assert.equal(hits[0].headers['x-api-resource-id'], 'seed-tts-1.0')

  assert.equal(volcanoResourceFor('zh_female_vv_uranus_bigtts'), 'seed-tts-2.0')
  assert.equal(volcanoResourceFor('zh_female_qinqienvsheng_moon_bigtts'), 'seed-tts-1.0')
})

test('原速不传 speech_rate（有些音色不认这个字段）', async () => {
  hits.length = 0
  respond = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(stream())
  }
  await volcanoSynth('正常语速', conf())
  assert.equal(JSON.parse(hits[0].body).req_params.audio_params.speech_rate, undefined)
})

test('没填 API Key 在本地就拦下来，不发请求', async () => {
  hits.length = 0
  await assert.rejects(() => volcanoSynth('嗨', { apiKey: '  ' }), /API Key/)
  assert.equal(hits.length, 0)
})

test('Key 不对：报错说人话，不是甩一串 code', async () => {
  respond = (res) => {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ header: { code: 45000010, message: 'Invalid X-Api-Key' } }))
  }
  await assert.rejects(() => volcanoSynth('嗨', conf()), /API Key 没被认出来/)
})

test('音色和模型版本对不上：报错里点出来是音色的问题', async () => {
  respond = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ header: { code: 55000000, message: 'mismatched with speaker' } }))
  }
  await assert.rejects(
    () => volcanoSynth('嗨', conf({ resourceId: 'seed-tts-1.0' })),
    /音色和模型版本对不上/,
  )
})

test('模型没开通：直接说去「开通管理」点一下', async () => {
  respond = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ header: { code: 45000030, message: 'resource not granted' } }))
  }
  await assert.rejects(() => volcanoSynth('嗨', conf()), /开通/)
})

test('音色清单：360 个上下、id 不重复、1.0 / 2.0 都有、中文男女都占一批', () => {
  const ids = VOLCANO_VOICES.map((v) => v.id)
  assert.ok(ids.length > 300, '预置音色数量：' + ids.length)
  assert.equal(new Set(ids).size, ids.length, '音色 id 不能重复')
  assert.ok(VOLCANO_VOICES.some((v) => v.ver === '2.0'))
  assert.ok(VOLCANO_VOICES.some((v) => v.ver === '1.0'))
  assert.ok(VOLCANO_VOICES.some((v) => v.group === '中文 · 女声'))
  assert.ok(VOLCANO_VOICES.some((v) => v.group === '中文 · 男声'))

  assert.ok(
    VOLCANO_VOICES.every((v) => v.id && v.name && v.group && (v.ver === '1.0' || v.ver === '2.0')),
  )
})

test('配置归一化：engine 认 volcano，脏值落回安全的一侧', () => {
  const c = normalize({
    voice: {
      engine: 'volcano',
      volcano: { apiKey: '  sk-abc  ', voiceType: '', resourceId: 'seed-tts-9.9', speedRatio: 9 },
    },
  })
  assert.equal(c.voice.engine, 'volcano')
  assert.equal(c.voice.volcano.apiKey, 'sk-abc')
  assert.equal(c.voice.volcano.voiceType, DEFAULTS.voice.volcano.voiceType)
  assert.equal(c.voice.volcano.resourceId, '', '只认 1.0 / 2.0 两个值，别的当没填')
  assert.equal(c.voice.volcano.speedRatio, 2, '语速限在 0.5~2')
})

test('面板不回传 API Key 原文，只说存没存', () => {
  const p = publicConfig(normalize({ voice: { volcano: { apiKey: 'sk-secret-123' } } }))
  assert.equal(p.voice.volcano.apiKey, '')
  assert.equal(p.voice.volcano.apiKeySet, true)
})

test('面板没动密码框（传空串）时保留原来的 Key', () => {
  const cur = normalize({ voice: { engine: 'volcano', volcano: { apiKey: 'sk-keep-me' } } })
  const next = mergeFromPanel(cur, { voice: { volcano: { apiKey: '' } } })
  assert.equal(next.voice.volcano.apiKey, 'sk-keep-me')
})

test('保存后的复刻音色通过语音服务使用选定资源；清空后恢复预置音色', async () => {
  hits.length = 0
  respond = (res) => res.end(stream())
  const { apply } = await import('../../packages/modules/voice/index.ts')
  const cfg = normalize({ voice: { engine: 'volcano', volcano: conf({
    resourceId: 'seed-tts-2.0', customVoiceType: '  S_TestSpeaker  ',
    customResourceId: 'seed-icl-1.0-concurr',
  }) } })
  const routes = new Map()
  const ctx = {
    root: { config: cfg },
    get: () => undefined,
    server: { get() {}, post(path, fn) { routes.set(path, fn) }, body: async (req) => req },
    provide() {},
  }
  const voice = apply(ctx, {})
  const r = await voice.speak('你好呀')
  assert.equal(r.engine, 'volcano')
  assert.equal(hits[0].headers['x-api-resource-id'], 'seed-icl-1.0-concurr')
  assert.equal(JSON.parse(hits[0].body).req_params.speaker, 'S_TestSpeaker')

  const preview = routes.get('/voice/volcano-preview')
  const draft = await preview({ customVoiceType: ' S_Draft ', customResourceId: 'seed-icl-1.0' })
  assert.equal(draft.ok, true, draft.message)
  assert.equal(hits[1].headers['x-api-resource-id'], 'seed-icl-1.0')
  assert.equal(hits[1].headers['x-api-key'], 'sk-test-key')
  assert.equal(JSON.parse(hits[1].body).req_params.speaker, 'S_Draft')
  const preset = await preview({
    customVoiceType: '', resourceId: '', voiceType: 'zh_female_qinqienvsheng_moon_bigtts',
  })
  assert.equal(preset.ok, true, preset.message)
  assert.equal(hits[2].headers['x-api-resource-id'], 'seed-tts-1.0')
  assert.equal(JSON.parse(hits[2].body).req_params.speaker, 'zh_female_qinqienvsheng_moon_bigtts')
  assert.equal(cfg.voice.volcano.customVoiceType, 'S_TestSpeaker', '试听不修改已保存的设置')

  ctx.root.config = normalize(mergeFromPanel(cfg, { voice: { volcano: { customVoiceType: '' } } }))
  await voice.speak('你好呀')
  assert.equal(hits[3].headers['x-api-resource-id'], 'seed-tts-2.0')
  assert.equal(JSON.parse(hits[3].body).req_params.speaker, cfg.voice.volcano.voiceType)
})

test('复刻资源不合法时采用 2.0，复刻失败时不建议切换预置音色', async () => {
  const cfg = normalize({ voice: { volcano: conf({
    customVoiceType: ' S_TestSpeaker ', customResourceId: 'unsupported',
  }) } })
  assert.equal(cfg.voice.volcano.customResourceId, 'seed-icl-2.0')
  respond = (res) => res.end(JSON.stringify({ code: 55000000, message: 'mismatched with speaker' }))
  await assert.rejects(() => volcanoSynth('你好呀', cfg.voice.volcano), /训练状态.*复刻版本/)
})

test('复刻音色遇到额度错误时优先提示额度，切换预置音色后保留复刻 ID', async () => {
  const clone = conf({ customVoiceType: 'S_Test', customResourceId: 'seed-icl-1.0' })
  respond = (res) => res.end(JSON.stringify({ code: 55000000, message: 'quota exceeded' }))
  await assert.rejects(() => volcanoSynth('测试', clone), /额度/)
  respond = (res) => res.end(stream())
  const preset = normalize({ voice: { volcano: { ...clone, voiceSource: 'preset' } } }).voice.volcano
  await volcanoSynth('测试', preset)
  assert.equal(JSON.parse(hits.at(-1).body).req_params.speaker, preset.voiceType)
  assert.equal(preset.customVoiceType, 'S_Test')
  await volcanoSynth('测试', { ...preset, voiceSource: 'clone' })
  assert.equal(JSON.parse(hits.at(-1).body).req_params.speaker, 'S_Test')
})

test('同一适配器下的方案试听和正式合成使用各自的密钥、音色和 HTTP 服务', async () => {
  const { apply } = await import('../../packages/modules/voice/index.ts')
  const { bindProfile, activeProfile } = await import('../../src/core/service/profile-scope.ts')
  const { profileKey } = await import('../../src/core/config/runtime-profiles.ts')
  const bot = { platform: 'qq', botId: 'adapter-onebot' }
  const profiles = ['a', 'b'].map(id => ({
    id, name: id, persona: '', isolate: ['voice'], services: {},
    proxy: 'http://proxy-' + id + '.test',
    bindings: [{ ...bot, groupId: id }],
  }))
  const voice = {}
  for (const { id } of profiles) {
    voice[profileKey(id)] = {
      platform: '@profile', botId: id,
      config: { volcano: { customVoiceType: 'S_' + id, apiKey: 'key-' + id } },
    }
  }
  const cfg = normalize({
    voice: { engine: 'volcano', volcano: conf({ apiKey: 'base' }) },
    runtimeProfiles: profiles,
    botOverrides: { voice },
  })
  const routes = new Map()
  const calls = []
  const service = apply({
    root: { config: cfg },
    get: () => undefined,
    server: { get() {}, post(path, fn) { routes.set(path, fn) }, body: async req => req },
    provide() {},
    http: {
      async fetch(url, init) {
        const data = JSON.parse(init.body)
        calls.push([activeProfile()?.proxy, data.req_params.speaker, init.headers['X-Api-Key']])
        return new Response(stream())
      },
    },
  }, {})
  for (const { id, proxy } of profiles) {
    const result = await routes.get('/voice/volcano-preview')({ bot: profileKey(id), apiKey: '' })
    assert.equal(result.ok, true, result.message)
    await bindProfile(cfg, { ...bot, id, type: 'group' })(() => service.speak('测试', { bot }))
    const expected = [proxy, 'S_' + id, 'key-' + id]
    assert.deepEqual(calls.splice(0), [expected, expected])
  }
  await service.speak('测试', { bot })
  assert.deepEqual(calls, [[undefined, cfg.voice.volcano.voiceType, 'base']])
})
