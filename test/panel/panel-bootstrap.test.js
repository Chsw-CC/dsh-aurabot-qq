import { tempV2Dir } from '../helpers/v2-data.js'
// 面板首屏提速：三条轻量 GET（/panel/bootstrap|pulse|config）+ /save 保存回执 回归测试
//
// 被测改动（feat/panel-firstscreen）：
//   · src/core/config.js：configRevision() / commitConfig(cfg, previous)（值不变不递增）
//   · src/core/modules.js：summarizeModules()（纯内存摘要）与 navigationRevision()（启停/失败递增）
//   · src/host.js：bootId、三条轻量 GET（未就绪 503 BOOTSTRAPPING、connections 只读缓存无探测）、
//     /save 回执新增 bootId / configRevision / committedPaths / unchangedPaths（RFC6901 路径）
//
// 启动方式对齐 test/panel-access-gate.test.js：AURABOT_DATA_DIR 隔离 + createFakeDsh。
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let fake
let api
let dataDir

before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-panel-firstscreen-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  // 预置密钥字段（测 /panel/config 脱敏）；网关全部关死（autoStart/autoAttach=false、无地址），
  // 保证「轻量 GET 无探测」的断言干净——有探测也打不出去，但配合 fetch 计数一起验。
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({
    enabled: true,
    modules: { 'broken-mod': { enabled: true } },
    owners: [{ platform: 'qq', userId: String(OWNER) }],
    ownerName: '主人',
    allow: { private: [OWNER], groups: [] },
    ext: { 'adapter-onebot': { wsUrl: '', httpToken: 'tok-secret-6789', wsToken: 'tok-secret-1234' } },
    imageGen: { enabled: false, apiKey: 'img-key-98765' },
    voice: { engine: 'windows', autoChance: 0 },
    stickers: { autoChance: 0 },
  }))
  // 一个 setup 必炸的用户模块：导航摘要里应出现 availability=error
  const broken = join(dataDir, 'modules', 'broken-mod')
  mkdirSync(broken, { recursive: true })
  writeFileSync(join(broken, 'index.mjs'), "export const name = '坏模块'; export function apply() { throw new Error('boom-测试炸') }\n")
  const voice = join(dataDir, 'modules', 'draft-voice')
  mkdirSync(voice, { recursive: true })
  writeFileSync(join(voice, 'package.json'), JSON.stringify({
    name: 'draft-voice', type: 'module', main: 'index.mjs', aurabot: { api: 3 },
  }))
  writeFileSync(join(voice, 'index.mjs'), `import { Schema } from '@aurabot/plugin-api'
    export const config = Schema.object({
      audio: Schema.path({ filters: ['.wav'] }).required(),
      transcript: Schema.string().required().title('录音逐字稿'),
    })
    export function apply(ctx) { ctx.server.get('/ready', () => ({ ok: true })) }`)
  const meter = join(dataDir, 'modules', 'metered-service')
  mkdirSync(meter, { recursive: true })
  writeFileSync(join(meter, 'package.json'), JSON.stringify({name:'metered-service', type:'module', main:'index.mjs', aurabot:{api:3, kind:'service'}}))
  writeFileSync(join(meter, 'index.mjs'), `export const kind = 'service'
    export function apply(ctx) {
      const calls = globalThis.__aurabotProbeMeter
      ctx.provide('metered-work', { async run(status) { return new Response(null, { status }) } })
      return { checkService() { calls.local++; return true }, testService() { calls.real++; return true } }
    }`)
  globalThis.__aurabotProbeMeter = {local:0, real:0}
  fake = createFakeDsh({ brain: async () => '嗯' })
  fake.ctx.webServer.port = 5123
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready.catch(() => {})
})

after(async () => {
  try { fake.dispose() } catch (e) {}
  try { await api?.dispose?.() } catch (e) {}
})

// ---- 小工具：自带 header 捕获的原始调用（fake.call 的 res 不记 header，测 no-store 用它） ----
async function callRaw(path, { method, headers = {}, body } = {}) {
  const full = '/aurabot/api' + path.split('?')[0]
  const r = fake.routes.get(full)
  assert.ok(r, `路由没注册：${path}`)
  let out = ''
  let status = 200
  const resHeaders = {}
  const req = {
    url: '/aurabot/api' + path,
    headers: { host: '127.0.0.1:5123', ...headers },
    method: method || (body != null ? 'POST' : 'GET'),
    async *[Symbol.asyncIterator]() { if (body) yield JSON.stringify(body) },
  }
  const res = {
    set statusCode(v) { status = v },
    get statusCode() { return status },
    setHeader(k, v) { resHeaders[k.toLowerCase()] = v },
    end(s) { out = s },
  }
  await r.handler(req, res)
  let json = null
  try { json = JSON.parse(out) } catch (e) {}
  return { status, headers: resHeaders, json, raw: () => out }
}

test('面板可按字段读取保存的密钥，普通配置读取仍脱敏', async () => {
  const body = { path: 'imageGen.apiKey' }
  const headers = { 'x-aurabot-reveal': '1' }
  assert.equal((await fake.call('/panel/secret', body, headers)).json().value, 'img-key-98765')
  assert.equal((await fake.call('/panel/secret', body)).status, 403)
  assert.equal((await fake.call('/panel/secret', body, headers, '203.0.113.7')).status, 403)
  assert.equal((await fake.call('/panel/secret', { path: 'ownerAuthorization' }, headers)).json().ok, false)
  assert.equal((await fake.call('/panel/config')).json().config.imageGen.apiKey, '')
})

const get = (path) => fake.call(path)
const jsonOf = async (path) => (await fake.call(path)).json()

import { registerBootstrap } from '../../packages/app/panel/system/bootstrap.ts'

// ================= 1. 三接口契约 =================

test('面板开关、测试按钮和业务调用各自按实际请求更新可用性', async () => {
  const calls = globalThis.__aurabotProbeMeter
  const toggle = enabled => callRaw('/save', {body:{modules:{'metered-service':{enabled}}}})
  const testButton = () => callRaw('/modules/service-test', {body:{id:'metered-service'}})
  const health = async () => (await callRaw('/modules/service-health?after=-1')).json
  await toggle(false)
  assert.equal(calls.real, 0)
  assert.equal((await toggle(true)).json.ok, true)
  assert.equal(calls.real, 1)
  await toggle(true)
  assert.equal(calls.real, 1)
  await testButton()
  assert.equal(calls.real, 2)
  const revision = (await health()).revision
  const waiting = callRaw('/modules/service-health?after=' + revision)
  const service = api.modules.services.require('metered-work')
  assert.equal((await service.run(502)).status, 502)
  assert.match((await waiting).json.entries['metered-service'].serviceError, /502/)
  assert.equal((await service.run(200)).status, 200)
  assert.equal((await health()).entries['metered-service'].serviceState, 'ready')
  await toggle(false)
  await toggle(true)
  assert.equal(calls.real, 3)
  assert.equal(calls.local, 1)
  await toggle(false)
})

test('bootstrap：字段齐全，bootId 是 UUID，三条 GET 同一 bootId', async () => {
  const b = await jsonOf('/panel/bootstrap')
  for (const k of ['ok', 'bootId', 'configRevision', 'version', 'controls', 'connections', 'modulesReady', 'navigationRevision', 'modules']) {
    assert.ok(Object.hasOwn(b, k), `bootstrap 缺字段 ${k}`)
  }
  assert.equal(b.ok, true)
  assert.match(b.bootId, UUID_RE, 'bootId 应是 UUID')
  assert.equal(b.modulesReady, true, 'boot 完成后 modulesReady 应为 true')

  const p = await jsonOf('/panel/pulse')
  for (const k of ['ok', 'bootId', 'configRevision', 'navigationRevision', 'controls', 'connections']) {
    assert.ok(Object.hasOwn(p, k), `pulse 缺字段 ${k}`)
  }
  const c = await jsonOf('/panel/config')
  for (const k of ['ok', 'bootId', 'configRevision', 'config']) assert.ok(Object.hasOwn(c, k), `config 缺字段 ${k}`)

  assert.equal(p.bootId, b.bootId, '同一实例三条 GET 的 bootId 一致')
  assert.equal(c.bootId, b.bootId)
  assert.equal(p.configRevision, b.configRevision)
  assert.equal(p.navigationRevision, b.navigationRevision)
})

test('bootstrap：controls 只有总开关 / 调试 / 安全模式', async () => {
  const { controls } = await jsonOf('/panel/bootstrap')
  assert.deepEqual(controls, { enabled: true, debug: false, safeMode: false })
})

test('connections：已配置但未登录的 OneBot 显示未连接的账号快照', async () => {
  const { connections } = await jsonOf('/panel/pulse')
  const onebot = connections.filter(row => row.instanceId === 'adapter-onebot')
  assert.equal(onebot.length, 1)
  assert.equal(onebot[0].configured, true)
  assert.equal(onebot[0].selfId, '')
  assert.notEqual(onebot[0].stage, 'connected')
})

test('/panel/config 走 publicConfig 脱敏：密钥不回原文，只回 *Set 标记', async () => {
  const { config } = await jsonOf('/panel/config')
  const onebot = config.ext['adapter-onebot']
  assert.equal(onebot.httpToken, '', 'httpToken 不能回原文')
  assert.equal(onebot.httpTokenSet, true, '要回 httpTokenSet=true 告诉面板已设置')
  assert.equal(onebot.wsToken, '')
  assert.equal(onebot.wsTokenSet, true)
  assert.equal(config.imageGen.apiKey, '')
  assert.equal(config.imageGen.apiKeySet, true)
  assert.equal(Object.hasOwn(config, 'ownerAuthorization'), false, '主人授权内部记录不能回面板')
  // 脱敏结果与直接调 publicConfig 一致（面板草稿的唯一来源就是它）
  const { publicConfig } = await import('../../src/core/config/index.ts')
  assert.deepEqual(config, publicConfig(api.getConfig(), api.modules.fields))
})

test('三条 GET 都带 no-store（首屏轮询绝不能被缓存）', async () => {
  for (const p of ['/panel/bootstrap', '/panel/pulse', '/panel/config']) {
    const r = await callRaw(p)
    assert.equal(r.status, 200)
    assert.equal(r.headers['cache-control'], 'no-store', `${p} 必须带 cache-control: no-store`)
  }
})

// ================= 2. 503 BOOTSTRAPPING =================

test('三个首屏入口在启动中返回 503，就绪后返回 200', async () => {
  const routes = new Map()
  registerBootstrap({
    bootId: 'starting', coreIsReady: () => false,
    http: { route: (path, fn) => routes.set(path, fn), send: (res, status, body) => Object.assign(res, { status, body }) },
  })
  for (const path of ['/panel/bootstrap', '/panel/pulse', '/panel/config']) {
    const res = {}
    await routes.get(path)({}, res)
    assert.equal(res.status, 503)
    assert.deepEqual(res.body, { ok: false, code: 'BOOTSTRAPPING', bootId: 'starting' })
  }
  // 动态：宿主就绪后绝不回 503
  for (const p of ['/panel/bootstrap', '/panel/pulse', '/panel/config']) {
    const r = await get(p)
    assert.equal(r.status, 200, `${p} 就绪后应是 200`)
    assert.notEqual(r.json().code, 'BOOTSTRAPPING')
  }
})

// ================= 3. 无探测隔离 =================

test('无探测隔离：三条 GET 期间全局 fetch 0 次调用（不打 OneBot）', async () => {
  const realFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (...args) => { calls++; return realFetch(...args) }
  try {
    await get('/panel/bootstrap')
    await get('/panel/pulse')
    await get('/panel/config')
  } finally {
    globalThis.fetch = realFetch
  }
  assert.equal(calls, 0, `三条轻量 GET 打了 ${calls} 次网络探测（首屏铁规矩：只读内存）`)
  // 顺手确认没把网关带起来：连接快照仍是非连接态
  const { connections } = await jsonOf('/panel/pulse')
  assert.ok(connections.every((c) => c.stage !== 'connected'), '轻量 GET 不允许触发连接')
})

// ================= 4. 保存回执 =================

test('面板可保存未填逐字稿的配置、从磁盘读回，启动和热更新仍检查必填字段', async () => {
  const id = 'draft-voice'
  const save = async patch => (await fake.call('/save', patch)).json()
  const toggle = enabled => save({ modules: { [id]: { enabled } } })
  const edit = fields => save({ ext: { [id]: fields } })
  const status = () => api.modules.status().find(row => row.id === id)
  const { dataDir: pluginDir } = await import('../../src/core/store/index.ts')
  const { readSettings } = await import('../../src/core/config/state/files.ts')
  const files = pluginDir('modules-data', id, 'files')
  mkdirSync(files, { recursive: true })
  writeFileSync(join(files, 'xiaohui-40s.wav'), Buffer.alloc(8))
  await toggle(true)
  await toggle(false)
  const audio = 'data/files/xiaohui-40s.wav'
  const draft = await edit({ audio, transcript: '' })
  assert.equal(draft.ok, true, draft.message)
  assert.equal(status().running, null)
  assert.equal(readSettings().ext[id].audio, audio)
  assert.equal(readSettings().ext[id].transcript, '')
  assert.equal((await edit({ audio: 'data/files/missing.wav' })).ok, false)
  const blocked = await toggle(true)
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'missing_required_config')
  assert.match(blocked.message, /逐字稿/)
  assert.equal(status().enabled, false)
  assert.equal(status().running, null)
  assert.equal((await jsonOf('/panel/config')).config.ext[id].audio, audio)
  assert.equal((await edit({ transcript: '听到的原话' })).ok, true)
  assert.equal((await toggle(true)).ok, true)
  assert.equal(status().running, 'user')
  assert.equal((await edit({ transcript: '' })).ok, true)
  assert.equal(status().running, null)
  assert.match(status().configError, /逐字稿/)
  await toggle(false)
})

test('保存回执：正常保存 committedPaths 正确，版本恰好 +1', async () => {
  const revBefore = (await jsonOf('/panel/pulse')).configRevision
  const r = (await fake.call('/save', { voice: { engine: 'http', http: { urlTemplate: 'http://127.0.0.1:9/tts?text={text}' } } })).json()
  assert.equal(r.ok, true)
  assert.match(r.bootId, UUID_RE, '保存回执也要带 bootId')
  assert.ok(r.committedPaths.includes('/voice/engine'), `committedPaths 应含 /voice/engine，实际 ${JSON.stringify(r.committedPaths)}`)
  assert.ok(r.committedPaths.includes('/voice/http/urlTemplate'), 'committedPaths 应含 /voice/http/urlTemplate')
  assert.deepEqual(r.unchangedPaths, [], '这次全是改动，unchangedPaths 应为空')
  assert.equal(r.configRevision, revBefore + 1, '一次提交，版本应恰好 +1')
  assert.equal(api.getConfig().voice.engine, 'http', '保存真的生效了')
})

test('保存回执：RFC6901 路径转义（~ → ~0、/ → ~1）', async () => {
  const invalid = (await fake.call('/save', { ext: { 'mod~a/b': { flag: true } } })).json()
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'invalid_plugin_name')
  assert.deepEqual(invalid.committedPaths, [])
  const dir = join(dataDir, 'config')
  const pending = join(dir, '.pending.json')
  assert.equal(existsSync(pending), false)
  // The storage API also rejects invalid IDs when called directly by a plugin.
  const cfg = api.getConfig()
  assert.throws(() => api.setConfig({ ...cfg, ext: { ...cfg.ext, 'mod~a/b': {} } }), /无效的插件包名/)
  assert.equal(existsSync(pending), false)
  // Replay a journal rejected by older versions before their first file write.
  const oldJob = { format: 3, entries: [{ id: 'mod~a/b', instance: '', uuid: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }], put: {}, retired: [], legacy: [] }
  writeFileSync(pending, JSON.stringify(oldJob))
  const r = (await fake.call('/save', { ext: { 'demo/mod': { 'flag~name': true } } })).json()
  assert.equal(r.ok, true)
  assert.equal(existsSync(pending), false)
  const rejected = readdirSync(dir).filter(name => name.startsWith('.rejected-'))
  assert.equal(rejected.length, 1)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, rejected[0]), 'utf8')), oldJob)
  assert.ok(r.committedPaths.includes('/ext/demo~1mod/flag~0name'), `含 ~ 与 / 的键要按 RFC6901 转义，实际 ${JSON.stringify(r.committedPaths)}`)
  assert.equal(api.getConfig().ext['demo/mod']?.['flag~name'], true, '转义路径要能对应回真实配置')
})

test('保存回执：值相同 → unchangedPaths + 版本不递增（不重复落盘）', async () => {
  const revBefore = (await jsonOf('/panel/pulse')).configRevision
  const r = (await fake.call('/save', { voice: { engine: 'http', http: { urlTemplate: 'http://127.0.0.1:9/tts?text={text}' } } })).json()
  assert.equal(r.ok, true)
  assert.deepEqual(r.committedPaths, [], '没变化的字段不能进 committedPaths')
  assert.ok(r.unchangedPaths.includes('/voice/engine'), 'unchangedPaths 应含 /voice/engine')
  assert.ok(r.unchangedPaths.includes('/voice/http/urlTemplate'))
  assert.equal(r.configRevision, revBefore, '值没变版本不得递增')
})

test('保存回执：校验失败 → committed/unchanged 都是空数组 + 当前版本', async () => {
  const revBefore = (await jsonOf('/panel/pulse')).configRevision
  const r = (await fake.call('/save', { memory: { passiveGroups: ['channel/../other'] } })).json()
  assert.equal(r.ok, false)
  assert.equal(r.code, 'invalid_passive_groups')
  assert.deepEqual(r.committedPaths, [], '校验失败不能有任何 committedPaths')
  assert.deepEqual(r.unchangedPaths, [], '校验失败也不能有 unchangedPaths')
  assert.equal(r.configRevision, revBefore, '失败的保存不递增版本')
  assert.match(r.bootId, UUID_RE)
})

// ================= 5. 版本语义 =================

test('configRevision：api.setConfig 写入推进版本；值相同不递增（单调不回退）', async () => {
  const { configRevision } = await import('../../src/core/config/index.ts')
  const r0 = configRevision()
  assert.equal((await jsonOf('/panel/pulse')).configRevision, r0, '面板接口报的版本要和 configRevision() 一致')
  api.setConfig({ ...api.getConfig(), ownerName: '版本递增主人' })
  assert.equal(configRevision(), r0 + 1, '有实际变化的 setConfig 要 +1')
  api.setConfig({ ...api.getConfig(), ownerName: '版本递增主人' })
  assert.equal(configRevision(), r0 + 1, '值完全相同的 setConfig 不得递增')
  api.setConfig({ ...api.getConfig(), ownerName: '版本递增主人2' })
  assert.equal(configRevision(), r0 + 2, '再次变化继续 +1（单调递增）')
})

test('重启语义：新实例（新 bootId）版本从 0 重算', async () => {
  // configRevision 计数器是模块级状态：真重启 = 新进程 = 新模块实例。这里用 cache-busting
  // import 拿一个全新实例来验证「实例内从 0 起算 + 实例内单调」。
  const fresh = await import('../../src/core/config/state/persist.ts?fresh-instance=1')
  assert.equal(fresh.configRevision(), 0, '全新实例版本从 0 起算')
  const loaded = fresh.loadConfig()
  const c1 = fresh.commitConfig({ ...loaded, ownerName: '新实例甲' }, loaded)
  assert.equal(fresh.configRevision(), 1, '首次提交 → 1')
  fresh.commitConfig(c1, c1)
  assert.equal(fresh.configRevision(), 1, '值相同不递增')
  fresh.commitConfig({ ...c1, ownerName: '新实例乙' }, c1)
  assert.equal(fresh.configRevision(), 2, '变化继续递增')
  // 宿主实例自己的版本不受新实例影响（各自独立计数）
  const host = await import('../../src/core/config/state/persist.ts')
  const rev = host.configRevision()
  assert.ok(rev >= 0)
  assert.equal((await jsonOf('/panel/pulse')).configRevision, rev)
})

// ================= 6. summarizeModules =================

test('summarizeModules：字段齐全、内置模块 ready、坏模块 error、导航版本一致', async () => {
  const mods = api.modules
  const s = mods.summarizeModules()
  assert.ok(Array.isArray(s.modules) && s.modules.length > 0, '要有模块摘要')
  assert.equal(s.navigationRevision, mods.navigationRevision(), '摘要里带的版本号要和 navigationRevision() 一致')
  const byId = new Map(s.modules.map((m) => [m.id, m]))
  // 每项字段齐全
  for (const m of s.modules) {
    for (const k of ['id', 'name', 'tab', 'navGroup', 'hasSettings', 'hasPanel', 'enabled', 'running', 'platforms', 'availability', 'error']) {
      assert.ok(Object.hasOwn(m, k), `模块摘要缺字段 ${k}（${m.id}）`)
    }
    assert.ok(['ready', 'error', 'disabled', 'stopped', 'unloaded'].includes(m.availability), `availability 枚举外的值：${m.availability}`)
  }
  // 内置模块在跑：ready + running='builtin'
  const mood = byId.get('mood')
  assert.ok(mood, '摘要要含内置模块 mood')
  assert.equal(mood.availability, 'ready')
  assert.equal(mood.running, 'builtin')
  assert.equal(mood.enabled, true)
  assert.equal(mood.error, '')
  // apply 必炸的用户模块：error 态
  const broken = byId.get('broken-mod')
  assert.ok(broken, '摘要要含坏的用户模块')
  assert.equal(broken.availability, 'error')
  assert.equal(broken.running, null)
  assert.match(broken.error, /boom-测试炸/, 'error 态要带错误消息')
})

test('导航版本：模块停/起时 navigationRevision 递增，摘要同步变化', async () => {
  const mods = api.modules
  const revBefore = mods.navigationRevision()
  const initial = mods.summarizeModules().modules
  for (const id of ['song', 'video']) {
    const mod = initial.find(m => m.id === id)
    assert.equal(mod.enabled, false)
    assert.equal(mod.running, null)
    assert.equal(mod.availability, 'disabled')
  }
  const on = (await fake.call('/save', { modules: { song: { enabled: true } } })).json()
  assert.equal(on.ok, true)
  assert.ok(mods.navigationRevision() > revBefore, '启用模块要递增导航版本')
  let song = mods.summarizeModules().modules.find((m) => m.id === 'song')
  assert.equal(song.availability, 'ready')
  assert.equal(song.running, 'builtin')
  assert.equal(song.enabled, true)

  const revOn = mods.navigationRevision()
  const off = (await fake.call('/save', { modules: { song: { enabled: false } } })).json()
  assert.equal(off.ok, true)
  assert.ok(mods.navigationRevision() > revOn, '停用模块要递增导航版本')
  song = mods.summarizeModules().modules.find((m) => m.id === 'song')
  assert.equal(song.availability, 'disabled', '停用后 availability=disabled')
  assert.equal(song.running, null)
  assert.equal(song.enabled, false)
})

test('首屏摘要只读取内存，不触发插件发现或工具构造', async () => {
  const { createModuleCatalog } = await import('../../src/core/module/kernel/catalog.ts')
  let probes = 0
  const forbidden = () => { probes++; throw new Error('unexpected discovery') }
  const def = {id:'example',name:'Example',panel:'dist/panel.js'}
  const record = {key:'example',moduleId:'example',source:'user',def,tools:[forbidden]}
  const catalog = createModuleCatalog({
    live: new Map([[record.key,record]]), errors:new Map(), routes:new Map(), userSeen:new Map(),
    builtinDefs:new Map(), installed:new Map(), discover:forbidden, panelFile:forbidden, isUserOn:()=>true, routesAtRoot:()=>false,
    modCfg:()=>({}), revision:()=>7,
  })
  const summary = catalog.summarizeModules()
  assert.equal(summary.navigationRevision,7)
  assert.equal(summary.modules[0].name,'Example')
  assert.equal(summary.modules[0].running,'user')
  assert.equal(summary.modules[0].hasPanel,true)
  assert.equal(probes,0)
})
