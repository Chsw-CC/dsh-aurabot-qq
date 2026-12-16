import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createImageGen } from '../../packages/modules/imagegen/engine.ts'
import { createImageProviders } from '../../src/core/service/image-providers.ts'
import { normalize } from '../../src/core/config/index.ts'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6kAAAAASUVORK5CYII=',
  'base64',
)
const log = { info() {}, warn() {} }
test('#641 火山方舟单图、多图、文生图全部使用 JSON generations，失败不丢图重试', async (t) => {
  const calls = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    calls.push({ path: req.url, headers: req.headers, body })
    res.setHeader('content-type', 'application/json')
    if (body.prompt === 'fail') {
      res.statusCode = 400
      res.end(JSON.stringify({ error: { message: 'unsupported image' } }))
      return
    }
    res.end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }))
  })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const cfg = normalize({
    imageGen: {
      enabled: true,
      provider: 'ark',
      apiKey: 'test',
      baseUrl: 'http://127.0.0.1:' + server.address().port + '/api/v3',
      model: 'ep-example',
      size: '2048x2048',
    },
  })
  const gen = createImageGen({ getConfig: () => cfg, log })
  const uri = 'data:image/png;base64,' + png.toString('base64')
  for (const images of [[], [png], [png, png]]) {
    assert.deepEqual(await gen.generate('测试', { images }), png)
    const { path, headers, body } = calls.at(-1)
    assert.equal(path, '/api/v3/images/generations')
    assert.equal(headers['content-type'], 'application/json')
    assert.equal(headers.authorization, 'Bearer test')
    assert.deepEqual(body, {
      model: 'ep-example',
      prompt: '测试',
      size: '2048x2048',
      response_format: 'url',
      ...(images.length ? { image: images.length === 1 ? uri : [uri, uri] } : {}),
    })
  }
  await assert.rejects(gen.generate('fail', { image: png }), /参考图/)
  assert.equal(calls.length, 4)
})
test('旧配置按方舟官方域名选择协议，其他兼容地址沿用 OpenAI', async () => {
  for (const [host, route] of [
    ['ark.cn-beijing.volces.com', 'generations'],
    ['ark.cn-beijing.volces.com.example.org', 'edits'],
  ]) {
    const gen = createImageGen({
      getConfig: () => ({
        imageGen: {
          enabled: true,
          provider: 'openai',
          baseUrl: 'https://' + host + '/api/v3',
          model: 'ep-test',
        },
      }),
      log,
      fetchImpl: async (url, init) => {
        assert.equal(url, 'https://' + host + '/api/v3/images/' + route)
        assert.equal(init.body instanceof FormData, route === 'edits')
        return Response.json({ data: [{ b64_json: png.toString('base64') }] })
      },
    })
    await gen.generate('测试', { image: png })
  }
})
test('社区生图探测失败或卸载后不得暴露候选项，不能回落到其他服务', async () => {
  const providers = createImageProviders()
  const ctrl = new AbortController()
  const service = {
    label: '本地画图',
    referenceLimit: 1,
    probe: async () => false,
    generate: async (request) => {
      assert.deepEqual(Object.keys(request).sort(), ['prompt', 'references', 'signal', 'size'])
      return request.references[0]
    },
  }
  await assert.rejects(providers.register('test', service, ctrl.signal), /连接失败/)
  const cfg = normalize({
    imageGen: { enabled: true, provider: 'plugin:test', fallbackEnabled: true },
  })
  assert.ok(cfg.modules.imagegen.enabled)
  const gen = createImageGen({
    providers,
    getConfig: () => cfg,
    log,
    local: { active: () => true },
    upstream: () => assert.fail('不能转发给其他服务'),
  })
  assert.equal(gen.enabled(), false)
  await providers.register('test', { ...service, probe: async () => true }, ctrl.signal)
  assert.ok(gen.enabled())
  assert.deepEqual(await gen.generate('画图', { image: png }), png)
  await assert.rejects(gen.generate('画图', { images: [png, png] }), /参考图/)
  ctrl.abort()
  assert.equal(gen.enabled(), false)
  await assert.rejects(gen.generate('画图'), /未连接/)
})
