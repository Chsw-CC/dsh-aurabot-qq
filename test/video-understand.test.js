// 视频理解模块的纯逻辑测试。不联网、不调第三方 API；ffmpeg 探测只碰本地。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import def from '../src/modules/video-understand/index.js'
import { grabLocalFrame, normalizeInput, probeMedia, resultCacheKey } from '../src/modules/video-understand/engine.js'
import { classifyError } from '../src/modules/video-understand/channels.js'
import { describeVideo, providerVideoModels, resolveVideoModel } from '../src/core/video-models.js'
import { findFfmpeg } from '../src/core/img.js'
import { MAX_VIDEO_REQUEST_BYTES, videoRequestBody } from '../src/core/video-request.js'
import { createCache, cacheKey } from '../src/modules/video-understand/cache.js'

const tmp = () => mkdtempSync(join(tmpdir(), 'vu-test-'))

function mockApi({ overrides = {}, t } = {}) {
  return {
    settings: () => ({ ...def.defaults, ...overrides }),
    config: () => ({ bili: {} }),
    dataDir: (...p) => join(t, ...p),
    dsh: { get: () => null },
    log: { info: () => {}, warn: () => {} },
    route: () => {},
    core: {}, // 没有 onebot
  }
}

test('模块契约：整段视频默认关，缓存默认开，面板只列出有效设置', () => {
  assert.equal(def.id, 'video-understand')
  assert.equal(def.settings.some(({ key }) => /ApiKey|BaseUrl|Model/.test(key)), false)
  assert.equal(def.defaults.nativeEnabled, false, '原生视频 API 默认关')
  assert.equal(def.defaults.cacheEnabled, true)
  assert.equal(def.defaults.frameCount, 6)
  // settings 表单里出现的键必须都在 defaults 里，防止面板写错键
  const keys = new Set(Object.keys(def.defaults))
  for (const s of def.settings) assert.ok(keys.has(s.key), `settings 键 ${s.key} 不在 defaults 里`)
})

test('normalizeInput：四种形态都能认出来', () => {
  assert.equal(normalizeInput('BV1xx411c7mD').kind, 'bilibili')
  assert.equal(normalizeInput('https://www.bilibili.com/video/BV1xx411c7mD?p=2').p, 2, '分P参数保留进缓存身份')
  assert.equal(normalizeInput('https://www.bilibili.com/video/av170001').kind, 'bilibili')
  assert.equal(normalizeInput('https://b23.tv/abc123').kind, 'bilibili-short')
  assert.equal(normalizeInput('https://example.com/a.mp4').kind, 'url')
  assert.equal(normalizeInput('C:\\videos\\demo.mp4').kind, 'local')
  assert.equal(normalizeInput({ path: 'D:/x/y.mp4' }).kind, 'local')
  assert.equal(normalizeInput({ url: 'https://example.com/a.mp4' }).kind, 'url')
  assert.equal(normalizeInput({ messageId: 12345 }).kind, 'qq-voice')
  assert.throws(() => normalizeInput(''), '空输入要抛错')
  assert.throws(() => normalizeInput({}), '空对象要抛错')
  assert.throws(() => normalizeInput('这不是视频$$'), '认不出的要抛错')
})

test('cache：读写往返、TTL 过期、损坏自愈、容量淘汰', () => {
  const t = tmp()
  const c = createCache({ dir: join(t, 'cache') })
  const key = cacheKey(['identity', { nv: true }])
  c.put(key, { hello: 'world' })
  const hit = c.get(key, 3600)
  assert.equal(hit.hello, 'world')
  assert.ok(hit.cachedAt, '命中结果带 cachedAt')
  assert.deepEqual(c.stats, { hits: 1, misses: 0 })

  // TTL：手动把记录改成旧时间
  const file = join(t, 'cache', key + '.json')
  const rec = JSON.parse(readFileSync(file, 'utf8'))
  rec.savedAt = Date.now() - 2 * 3600 * 1000
  writeFileSync(file, JSON.stringify(rec))
  assert.equal(c.get(key, 3600), null, '过期当未命中')
  assert.ok(!existsSync(file), '过期记录被清掉')

  // 损坏自愈
  const bad = cacheKey(['bad'])
  writeFileSync(join(t, 'cache', bad + '.json'), '{oops')
  assert.equal(c.get(bad, 3600), null, '损坏当未命中')
  assert.ok(!existsSync(join(t, 'cache', bad + '.json')), '损坏记录被清掉')

  // 容量淘汰：上限 2，放 3 个剩 2
  const c2 = createCache({ dir: join(t, 'cache2') })
  for (const k of ['a', 'b', 'c']) c2.put(cacheKey([k]), {})
  c2.trim(2)
  assert.equal(c2.count(), 2)
})

test('classifyError：content-filter 必须不可重试，限流/服务端/超时可重试', () => {
  const mk = (props) => classifyError(Object.assign(new Error('x'), props))
  assert.equal(mk({ status: 401 }).kind, 'auth')
  assert.equal(mk({ status: 401 }).retryable, false)
  assert.equal(mk({ status: 429 }).retryable, true, '限流可重试')
  assert.equal(mk({ status: 500 }).retryable, true, '服务端可重试')
  assert.equal(mk({ status: 404 }).kind, 'notfound')
  const cf = classifyError(new Error('content_filter: sensitive content detected'))
  assert.equal(cf.kind, 'content-filter')
  assert.equal(cf.retryable, false, '内容审查绝不可重试（避免重复计费）')
  const cf2 = classifyError(new Error('您的请求包含敏感内容，无法处理'))
  assert.equal(cf2.retryable, false, '中文审查话术同样不可重试')
  const to = classifyError(Object.assign(new Error('timeout'), { name: 'TimeoutError' }))
  assert.equal(to.retryable, true, '超时可重试')
  assert.equal(classifyError(new Error('fetch failed')).retryable, true, '网络错误可重试')
})

test('setup：导出视频能力检查并保留面板路由的访问控制', async () => {
  const t = tmp()
  const routes = new Map()
  const api = mockApi({ t })
  api.route = (path, handler, options) => routes.set(path, { handler, options })
  const engine = def.setup(api)
  for (const fn of ['understand', 'canWatchNative', 'supports', 'estimate', 'status', 'clearCache']) {
    assert.equal(typeof engine[fn], 'function', `导出 ${fn}`)
  }
  assert.ok(routes.has('/video-understand/status'))
  assert.ok(routes.has('/video-understand/clear-cache'))
  assert.deepEqual(routes.get('/video-understand/status').options, { access: 'panel' })
  assert.deepEqual(routes.get('/video-understand/clear-cache').options, { access: 'panel' })

  const clearHandler = routes.get('/video-understand/clear-cache').handler
  const getRes = await clearHandler({ method: 'GET' })
  assert.equal(getRes.ok, false, 'clear-cache 拒绝 GET 请求')
  const postRes = await clearHandler({ method: 'POST' })
  assert.equal(postRes.ok, true, 'clear-cache 放行 POST 请求')
})

test('supports：按输入类型与配置给路线（同步零网络）', () => {
  const t = tmp()
  const api = mockApi({ t })
  const engine = def.setup(api)
  const bv = engine.supports('BV1xx411c7mD')
  assert.equal(bv.input.kind, 'bilibili')
  const byName = Object.fromEntries(bv.routes.map((r) => [r.route, r]))
  assert.equal(byName.subtitle.ok, true, 'B站有字幕路线')
  assert.equal(byName.native.ok, false, '原生 API 默认关')

  const noSub = def.setup(mockApi({ t, overrides: { preferSubtitle: false } })).supports('BV1xx411c7mD')
  assert.equal(Object.fromEntries(noSub.routes.map((r) => [r.route, r])).subtitle.ok, false)

  const local = engine.supports('C:\\videos\\demo.mp4')
  assert.equal(Object.fromEntries(local.routes.map((r) => [r.route, r])).subtitle.ok, false, '本地文件没有字幕路线')

  const ptt = engine.supports({ messageId: 1 })
  assert.ok(ptt.routes.some((r) => r.route === 'ptt'), '语音条给 ptt 路线')
  assert.ok(engine.supports('!!!').error, '认不出的输入给 error')
})

test('understand 错误路径：空输入 / 认不出 / 文件不存在 / 超限 / 语音条没 onebot，全部不炸', async () => {
  const t = tmp()
  const engine = def.setup(mockApi({ t }))
  await assert.rejects(() => engine.understand(''))
  await assert.rejects(() => engine.understand('这不是视频$$'))

  await assert.rejects(
    () => engine.understand(join(t, 'no-such-file.mp4')),
    (e) => e.code === 'ENOENT',
    '文件不存在给 ENOENT',
  )

  const small = join(t, 'tiny.mp4')
  writeFileSync(small, Buffer.alloc(2048, 1))
  await assert.rejects(
    () => def.setup(mockApi({ t, overrides: { maxSizeMB: 0.001 } })).understand(small),
    (e) => e.code === 'TOO_BIG',
    '超过大小上限给 TOO_BIG（不产生任何费用）',
  )

  await assert.rejects(
    () => engine.understand({ messageId: 999 }),
    (e) => e.code === 'NO_RESULT' && e.tried.some((x) => x.route === 'ptt' && !x.ok),
    '语音条拿不到 onebot 时记录失败原因再抛 NO_RESULT',
  )

  // SSRF：内网地址直接拒绝
  await assert.rejects(() => engine.understand('http://127.0.0.1:9/x.mp4'))
})

test('status：双通道就绪情况如实上报', () => {
  const t = tmp()
  const engine = def.setup(mockApi({ t }))
  const st = engine.status()
  assert.equal(st.enabled, true)
  assert.equal(st.channels.visual.channel, 'dsh')
  assert.equal(st.channels.visual.ready, false, '没有配置 DSH 模型时视觉不就绪')
  assert.equal(st.channels.asr.ready, false, '没有 DSH 语音输入时 ASR 不就绪')
  assert.ok(st.cache && typeof st.cache.entries === 'number')
  assert.equal(engine.clearCache().ok, true)
})

/* ---------------- 验收修复回归（M1~M4） ---------------- */

test('M1 classifyError：带状态码的审查话术也必须不可重试（状态码分支不再短路）', () => {
  const mk = (status, msg) => classifyError(Object.assign(new Error(msg), { status }))
  const r1 = mk(500, 'HTTP 500: {"error":{"code":"content_filter"}}')
  assert.equal(r1.kind, 'content-filter')
  assert.equal(r1.retryable, false, '500 + content_filter 不可重试')
  const r2 = mk(400, '您的请求包含敏感内容，无法处理')
  assert.equal(r2.retryable, false, '400 + 中文审查话术不可重试')
  assert.equal(mk(429, 'too many requests').retryable, true, '429 无审查词仍可重试')
  assert.equal(mk(500, 'internal error').retryable, true, '500 无审查词仍可重试')
})

test('n1 审查关键词收窄：普通 5xx 消息不再被误判为 content-filter（验收回归用例）', () => {
  const mk = (status, msg) => classifyError(Object.assign(new Error(msg), { status }))
  const r1 = mk(500, 'header is case sensitive')
  assert.equal(r1.kind, 'server')
  assert.equal(r1.retryable, true, `'header is case sensitive' 不含 sensitive content 短语，应可重试`)
  const r2 = mk(500, 'safety check failed in gateway')
  assert.equal(r2.kind, 'server', `'safety check failed' 不再命中已删除的 safety 裸词`)
  assert.equal(r2.retryable, true)
  const r3 = mk(500, 'request body is invalid: moderation_id missing')
  assert.equal(r3.kind, 'bad-request', `'moderation_id missing' 是参数错误（负向断言拦住审查判定）`)
  assert.equal(r3.retryable, false, '参数错误不可重试')
  const r4 = mk(500, 'database safety valve triggered')
  assert.equal(r4.kind, 'server')
  assert.equal(r4.retryable, true)

  // 收窄后真审查必须仍然不可重试（原矩阵不回归）
  assert.equal(mk(500, 'HTTP 500: {"error":{"code":"content_filter"}}').retryable, false, '真 500+content_filter 仍不可重试')
  assert.equal(mk(400, '您的请求包含敏感内容，无法处理').retryable, false, '真 400+敏感内容 仍不可重试')
  assert.equal(mk(403, 'content policy violation').retryable, false, 'content policy violation 仍不可重试')
  assert.equal(mk(500, 'moderation check failed for this content').retryable, false, 'moderation + 内容语义仍不可重试')
})

test('n1b 裸 violation 收窄：协议/Schema 违规是普通 5xx，不再误判为审查（第三轮验收回归用例）', () => {
  const mk = (status, msg) => classifyError(Object.assign(new Error(msg), { status }))
  const r1 = mk(500, 'protocol violation detected')
  assert.equal(r1.kind, 'server', `'protocol violation detected' 是普通 5xx`)
  assert.equal(r1.retryable, true)
  const r2 = mk(500, 'schema violation in response')
  assert.equal(r2.kind, 'server', `'schema violation in response' 是普通 5xx`)
  assert.equal(r2.retryable, true)
  const r3 = mk(500, 'moderation_id invalid')
  assert.equal(r3.kind, 'server', `'moderation_id invalid' 可能是网关临时故障，回落 server 可重试`)
  assert.equal(r3.retryable, true)
  const r4 = mk(500, 'moderation_id missing')
  assert.equal(r4.kind, 'bad-request', `'moderation_id missing' 仍是参数错误不可重试`)
  assert.equal(r4.retryable, false)
  assert.equal(mk(403, 'content policy violation').kind, 'content-filter', 'content policy violation 仍是审查')
  assert.equal(mk(500, 'content policy violation').retryable, false, '500 + content policy violation 仍不可重试')
})

test('同名模型按 DSH 服务商分别认定能力，整段请求复用线路凭据和请求头', async (t) => {
  const requests = []
  const id = 'catalog/clip-reader'
  const providers = ['video', 'picture']
  let wrappedSizeError = false
  const srv = createServer(async (req, res) => {
    const provider = req.url.split('/')[1]
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ provider, headers: req.headers, body })
    if (req.method === 'GET') {
      res.end(JSON.stringify({ data: [{ id, modalities: { input: provider === 'video' ? ['video'] : ['image'] } }] }))
    } else if (wrappedSizeError) {
      res.writeHead(400)
      res.end(JSON.stringify({ error: { message: 'Request bodies must be at most 64 MiB (HTTP 413)' } }))
    } else {
      res.writeHead(429)
      res.end('request rejected')
    }
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  t.after(() => srv.close())
  const base = `http://127.0.0.1:${srv.address().port}`
  const models = [{ id }]
  const services = {
    llm: { listConfigurableProviders: () => providers.map((provider) => ({ provider, settingsNs: 'pi-ai', settingsPath: ['providers', provider] })), listModels: () => models },
    settings: { describe: () => [{ ns: 'pi-ai', revision: 1, value: { providers: Object.fromEntries(providers.map((provider) => [provider, {
      api: 'openai-completions', baseURL: `${base}/${provider}/v1`, apiKeyEnv: `${provider}_KEY`, headers: { 'x-provider-route': provider },
    }])) } }] },
    credentials: { resolve: async (ref) => ({ value: `fixture-${ref}` }) },
  }
  const dsh = { get: (key) => services[key] }
  assert.ok((await providerVideoModels(dsh, 'video', models)).has(id))
  assert.equal((await providerVideoModels(dsh, 'picture', models)).has(id), false)
  assert.equal(await resolveVideoModel(dsh, { model: { provider: 'picture', model: id } }), null)
  const cfg = { model: { provider: 'picture', model: id, videoUnderstandingModel: { provider: 'video', model: id } } }
  const route = await resolveVideoModel(dsh, cfg)
  assert.equal(route.model, id)
  const api = mockApi({ t: tmp(), overrides: { nativeEnabled: true, maxDurationSec: 5 } })
  const engine = def.setup({ ...api, dsh, config: () => cfg })
  assert.deepEqual(engine.status().channels.native.target, cfg.model.videoUnderstandingModel)
  assert.equal(await engine.canWatchNative(5), true)
  assert.equal(await engine.canWatchNative(6), false)
  assert.equal(await engine.canWatchNative(), false)
  assert.equal(engine.nativeDownloadLimit(), 1024 * 1024 * 1024)
  await assert.rejects(describeVideo(dsh, route, { sourceUrl: 'https://cdn.example.test/clip.mp4' }), { status: 429 })
  assert.deepEqual(requests.map((r) => r.headers.authorization), ['Bearer fixture-video_KEY', 'Bearer fixture-picture_KEY', 'Bearer fixture-video_KEY'])
  assert.equal(requests[2].headers['x-provider-route'], 'video')
  const body = JSON.parse(requests[2].body)
  assert.equal(body.model, id)
  assert.equal(body.messages[0].content[0].type, 'video_url')
  wrappedSizeError = true
  await assert.rejects(describeVideo(dsh, route, { sourceUrl: 'https://cdn.example.test/clip.mp4' }), {
    status: 413,
    message: /HTTP 413.*请求体超过线路上限/,
  })
})

test('原生视频计入 UTF-8 JSON 和 Base64 补齐后的实际请求字节数', async (t) => {
  const root = tmp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const localPath = join(root, 'input.mp4')
  const bytes = Buffer.from([0, 1, 2, 255])
  writeFileSync(localPath, bytes)
  const args = { model: '模型', prompt: '看画面\n"字幕"', localPath }
  const body = await videoRequestBody(args)
  const size = Buffer.byteLength(body)
  assert.ok(size > body.length)
  assert.equal(await videoRequestBody({ ...args, maxBytes: size }), body)
  await assert.rejects(videoRequestBody({ ...args, maxBytes: size - 1 }), /压缩需要 ffmpeg/)
  assert.equal(JSON.parse(body).messages[0].content[0].video_url.url, 'data:video/mp4;base64,' + bytes.toString('base64'))
})

test('原生请求超限时用 ffmpeg 压缩全片才发送，保留首尾画面和源音轨', async (t) => {
  const ffmpeg = findFfmpeg()
  if (!ffmpeg) return t.skip('缺少可选的 ffmpeg')
  const encoders = execFileSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true })
  if (!encoders.includes('libx264')) return t.skip('ffmpeg 未提供 libx264')
  const root = tmp()
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const localPath = join(root, 'source.mp4')
  const fixture = fileURLToPath(new URL('../assets/model-test.mp4', import.meta.url))
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', fixture,
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'copy', '-c:a', 'aac', '-movflags', '+faststart', localPath],
  { windowsHide: true })
  // MP4 的 free box 扩大文件体积，保留原始四秒的音画内容。
  const originalSize = statSync(localPath).size
  const paddingSize = 48 * 1024 * 1024
  const paddingHeader = Buffer.alloc(8)
  paddingHeader.writeUInt32BE(paddingSize)
  paddingHeader.write('free', 4, 'ascii')
  appendFileSync(localPath, paddingHeader)
  truncateSync(localPath, originalSize + paddingSize)
  assert.ok(Math.ceil(statSync(localPath).size / 3) * 4 > MAX_VIDEO_REQUEST_BYTES)
  assert.ok(statSync(localPath).size < MAX_VIDEO_REQUEST_BYTES)
  const submitted = join(root, 'submitted.mp4')
  const send = t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    assert.ok(Buffer.byteLength(body) <= MAX_VIDEO_REQUEST_BYTES)
    const { video_url: { url } } = JSON.parse(body).messages[0].content[0]
    writeFileSync(submitted, Buffer.from(url.split(',')[1], 'base64'))
    return Response.json({ choices: [{ message: { content: '描述' } }] })
  })
  const dsh = { get: () => null }
  const route = { provider: 'fixture', model: 'video', base: 'https://provider.example.test/v1', nativeEnv: [] }
  await assert.rejects(describeVideo(dsh, route, { localPath }), /压缩需要 ffmpeg/)
  assert.equal(send.mock.callCount(), 0)
  const result = await describeVideo(dsh, route, { localPath, ffmpeg, durationSec: 4 })
  assert.equal(result.text, '描述')
  assert.equal(send.mock.callCount(), 1)
  const media = await probeMedia(ffmpeg, submitted)
  assert.ok(Math.abs(media.durationSec - 4) <= 0.1)
  assert.equal(media.hasAudio, true)
  const [start, end] = await Promise.all([grabLocalFrame(ffmpeg, submitted, 0.25), grabLocalFrame(ffmpeg, submitted, 3.75)])
  assert.ok(start && end)
  assert.notDeepEqual(start, end)
})

test('M3 estimate：内网 URL 被 SSRF 校验拒绝，不发起连接', async () => {
  const t = tmp()
  const engine = def.setup(mockApi({ t }))
  const r = await engine.estimate('http://127.0.0.1:9/x.mp4')
  assert.ok(r.error, `应返回 error 字段（实际 ${JSON.stringify(r)}）`)
})

test('resultCacheKey：提示词、识图模型和调用选项影响缓存键', () => {
  const id = 'bili:BV1xx411c7mD:p1'
  const d = def.defaults
  const k = (over, opt = {}, models = {}) => resultCacheKey(id, { ...d, ...over }, opt, models)
  const base = k()
  assert.notEqual(k({ visualPrompt: '自定义提示词' }), base, '换提示词')
  assert.notEqual(k({}, {}, { vision: { provider: 'dsh', model: 'different' } }), base, '换 DSH 识图模型')
  assert.notEqual(k({ asrLanguage: 'zh' }), base, '换语言提示')
  assert.notEqual(k({}, { saveFrames: true }), base, 'saveFrames 参与 key')
  assert.notEqual(k({}, { needsVisual: true }), base, 'needsVisual 参与 key')
  // n2：路线开关与语言覆盖也参与 key
  assert.notEqual(k({}, { language: 'zh' }), base, 'options.language 参与 key')
  assert.notEqual(k({ preferSubtitle: false }), base, 'cfg.preferSubtitle 参与 key')
  assert.notEqual(k({}, { preferSubtitle: false }), base, 'options.preferSubtitle 参与 key')
  assert.notEqual(k({ preferAsr: false }), base, 'cfg.preferAsr 参与 key')
  assert.notEqual(k({ autoVisual: false }), base, 'cfg.autoVisual 参与 key')
})

test('P2 契约：api:1 兼容 checkDef、clearCache 仅清 cache/frames、模块面板密码字段按 *Set 渲染', async () => {
  const { checkDef } = await import('../src/core/modules.js')
  assert.equal(def.api, undefined, '缺省按 api: 1 兼容')
  assert.equal(checkDef(def, 'video-understand'), '', 'checkDef 应放行 api: 1（默认）')

  const { mkdirSync } = await import('node:fs')
  const root = tmp()
  const api = mockApi({ t: root })
  const engine = def.setup(api)
  mkdirSync(join(root, 'cache'), { recursive: true })
  mkdirSync(join(root, 'frames', 'clip1'), { recursive: true })
  mkdirSync(join(root, 'other'), { recursive: true })
  writeFileSync(join(root, 'cache', 'entry.json'), '{}')
  writeFileSync(join(root, 'frames', 'clip1', '01.jpg'), 'x')
  writeFileSync(join(root, 'keep.json'), '{"keep":1}')
  writeFileSync(join(root, 'other', 'keep.txt'), 'ok')

  const res = engine.clearCache()
  assert.deepEqual(res, { ok: true })
  assert.equal(existsSync(join(root, 'cache', 'entry.json')), false, 'cache 目录下条目应被清空')
  assert.equal(existsSync(join(root, 'frames', 'clip1')), false, 'frames 目录下帧文件应被清空')
  assert.equal(readFileSync(join(root, 'keep.json'), 'utf8'), '{"keep":1}', '同目录非缓存文件不受影响')
  assert.equal(readFileSync(join(root, 'other', 'keep.txt'), 'utf8'), 'ok', '其他子目录文件不受影响')

  const clientSrc = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')
  assert.match(clientSrc, /if \(s\.type === 'password'\) return f\.text\(p, \{ type: 'password', placeholder: getPath\(draft, p \+ 'Set'\) \? '已保存（不改就留空）' : s\.placeholder \|\| '' \}\)/)
})
