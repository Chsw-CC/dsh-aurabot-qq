import test from 'node:test'
import assert from 'node:assert/strict'
import { createImageGen } from '../../packages/modules/imagegen/engine.ts'
import { normalize, publicConfig, mergeFromPanel } from '../../src/core/config/index.ts'
const log = { info() {}, debug() {}, warn() {} }
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII=',
  'base64',
)
const config = () =>
  normalize({
    imageGen: {
      enabled: true,
      baseUrl: 'https://one.invalid/v1',
      model: 'one',
      fallbackEnabled: true,
      fallbacks: [
        { id: 'a', baseUrl: 'https://two.invalid/v1', model: 'two', apiKey: 'sample-secret' },
        { id: 'b', baseUrl: 'https://three.invalid/v1', model: 'three' },
      ],
    },
  })
test('OpenAI b64_json accepts an image data URL and still checks the decoded bytes', async () => {
  const response = (bytes) => async () =>
    Response.json({
      data: [{ b64_json: 'data:image/png;base64,' + bytes.toString('base64') }],
    })
  const generate = (bytes) =>
    createImageGen({ getConfig: config, log, fetchImpl: response(bytes) }).generate('test')
  assert.deepEqual(await generate(png), png)
  await assert.rejects(generate(Buffer.from('not an image')), /生图接口返回的不是图片/)
})

test('failed image requests retry configured models in priority order', async () => {
  const c = config(),
    calls = [],
    reasons = []
  const fetchImpl = async (url) => {
    calls.push(url)
    if (calls.length === 1)
      return { ok: false, status: 400, json: async () => ({ message: 'bad request' }) }
    if (calls.length === 2) throw new TypeError('fetch failed')
    return { ok: true, json: async () => ({ data: [{ b64_json: png.toString('base64') }] }) }
  }
  const gen = createImageGen({ getConfig: () => c, log, fetchImpl, codexAuth: {} })
  assert.deepEqual(
    await gen.generate('test', {
      onRetry: ({ error }) => reasons.push(error.imageStatus || error.imageNetworkFailure),
    }),
    png,
  )
  assert.deepEqual(
    calls.map((x) => new URL(x).hostname),
    ['one.invalid', 'two.invalid', 'three.invalid'],
  )
  assert.deepEqual(reasons, [400, true])
})
test('panel hides fallback secrets and retains them after reordering', () => {
  const c = config(),
    pub = publicConfig(c)
  assert.equal(pub.imageGen.fallbacks[0].apiKey, '')
  pub.imageGen.fallbacks.reverse()
  assert.equal(mergeFromPanel(c, pub).imageGen.fallbacks[1].apiKey, 'sample-secret')
})

test('fallback preserves reference image and explicit size', async () => {
  const c = config(),
    calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: options.body })
    if (calls.length === 1)
      return { ok: false, status: 500, json: async () => ({ message: 'failed' }) }
    return { ok: true, json: async () => ({ data: [{ b64_json: png.toString('base64') }] }) }
  }
  const gen = createImageGen({ getConfig: () => c, log, fetchImpl, codexAuth: {} })
  assert.deepEqual(
    await gen.generate('test', { image: png, shape: 'portrait', size: '2048x2048' }),
    png,
  )
  assert.deepEqual(
    calls.map((c) => new URL(c.url).pathname),
    ['/v1/images/edits', '/v1/images/edits'],
  )
  for (const { body } of calls) {
    assert.equal(body.get('size'), '2048x2048')
    assert.deepEqual(Buffer.from(await body.get('image').arrayBuffer()), png)
  }
})

test('changing image service origins requires a key for the new destination', () => {
  const c = config()
  c.imageGen.apiKey = 'primary-test-key'
  const draft = publicConfig(c).imageGen
  draft.baseUrl = 'https://ntmd.cn/v1'
  draft.fallbacks[0].baseUrl = 'https://replacement.invalid/v1'
  const saved = mergeFromPanel(c, { imageGen: draft }).imageGen
  assert.equal(saved.apiKey, '')
  assert.equal(saved.fallbacks[0].apiKey, '')
  assert.equal(
    mergeFromPanel(c, { imageGen: { baseUrl: 'https://one.invalid/v2' } }).imageGen.apiKey,
    'primary-test-key',
  )
  assert.equal(normalize({ imageGen: { apiKey: 'previous-key' } }).imageGen.baseUrl, '')
  assert.equal(normalize({}).imageGen.baseUrl, 'https://ntmd.cn/v1')
})

test('retired image protocols cannot send image requests or switch to a fallback', async () => {
  for (const provider of ['codex', 'minimax']) {
    const c = config()
    c.imageGen.provider = provider
    let calls = 0
    const gen = createImageGen({
      getConfig: () => c,
      log,
      fetchImpl: async () => {
        calls++
        throw new Error('unexpected request')
      },
    })
    assert.equal(gen.enabled(), false)
    await assert.rejects(gen.generate('test'), /选择 OpenAI/)
    assert.equal(calls, 0)
  }
})
