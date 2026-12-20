import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { buildWav } from '../../src/core/message/media/wav.ts'
import { normalize, mergeFromPanel, publicConfig } from '../../src/core/config/index.ts'
import { configForBot } from '../../src/core/config/bot-overrides.ts'
import { profileKey } from '../../src/core/config/runtime-profiles.ts'
import { bindProfile } from '../../src/core/service/profile-scope.ts'
import { collectBotScopeOptions, buildScopedDraft, applyScopedDraftUpdate } from '../../client/tabs/system/bot-scope-state.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'
import { ServiceRegistry } from '../../src/core/service/registry.ts'
import { boundPersona } from '../../src/persona/bindings.ts'

const botId = 'sandbox-bot'
const target = id => ({ platform: 'sandbox', botId, type: 'group', id })
const profile = (id, proxy = '') => ({
  name: id, id, persona: 'role' + id, proxy, isolate: ['speaker-' + id],
  services: { voice: 'speaker-' + id },
  bindings: [{ platform: 'sandbox', botId, groupId: id }],
})

test('保留适配器配置，群和默认方案逐层继承，跨群恢复作用域，缺失服务拒绝回退', async () => {
  const a = profile('a'), b = profile('b')
  b.bindings[0].groupId = ''
  const cfg = normalize({
    persona: { current: 'fallback', bindings: [{ platform: 'sandbox', botId, persona: 'original' }] },
    botOverrides: { voice: {
      [JSON.stringify(['sandbox', botId])]: { platform: 'sandbox', botId, config: { autoMaxChars: 71 } },
      [profileKey('a')]: { platform: '@profile', botId: 'a', config: { autoChance: 0.2 } },
    } },
  })
  assert.equal(boundPersona(cfg, target('a')), 'original')
  const next = mergeFromPanel(cfg, { runtimeProfiles: [a, b] })
  assert.deepEqual(publicConfig(next).runtimeProfiles, [a, b])
  assert.equal(boundPersona(next, target('a')), 'rolea')
  assert.equal(boundPersona(next, { ...target('a'), type: 'private' }), 'roleb')
  assert.equal(boundPersona(next, { ...target('a'), botId: 'other' }), 'fallback')
  assert.throws(() => mergeFromPanel(cfg, { runtimeProfiles: [a, { ...a, id: 'other' }] }), /绑定/)
  const services = new ServiceRegistry()
  services.provide('voice', { speak: () => 'default' }, 'voice')
  const off = services.provide('voice', { speak: () => 'a' }, 'speaker-a', true)
  services.provide('voice', { speak: () => 'b' }, 'speaker-b', true)
  await bindProfile(next, target('a'))(async () => {
    assert.equal(configForBot(next, 'voice', target('a')).autoMaxChars, 71)
    assert.equal(configForBot(next, 'voice', target('a')).autoChance, 0.2)
    await bindProfile(next, target('b'))(async () => {
      await delay(2)
      assert.equal(services.require('voice').speak(), 'b')
    })
    assert.equal(services.require('voice').speak(), 'a')
    off()
    assert.throws(() => services.require('voice'), /不可用/)
  })
  assert.equal(services.require('voice').speak(), 'default')
})

test('方案编辑继承适配器值，只保存修改项，不影响旧配置', () => {
  const draft = { runtimeProfiles: [profile('a')], voice: { voice: 'global', enabled: true }, botOverrides: { voice: {
    [JSON.stringify(['sandbox', botId])]: { platform: 'sandbox', botId, config: { voice: 'adapter' } },
  } } }
  const options = collectBotScopeOptions({ connections: [{ platform: 'sandbox', id: botId }] }, draft, 'voice')
  const scope = options.find(o => o.key === profileKey('a'))
  const scoped = buildScopedDraft(draft, 'voice', scope)
  assert.equal(scoped.voice.voice, 'adapter')
  scoped.voice.enabled = false
  const updated = applyScopedDraftUpdate(draft, scoped, 'voice', scope)
  assert.deepEqual(updated.botOverrides.voice[scope.key].config, { enabled: false })
  assert.deepEqual(updated.voice, { voice: 'global', enabled: true })
  assert.equal(updated.botOverrides.voice[JSON.stringify(['sandbox', botId])].config.voice, 'adapter')
})

test('缓存的 HTTP 方法按群选择社区实现，嵌套调用后恢复，服务下线拒绝回落', async t => {
  const services = new ServiceRegistry()
  const runtimeProfiles = [profile('a'), profile('b')]
  runtimeProfiles[0].isolate.push('consumer')
  services.provide('http', { fetch: () => 'default' }, 'http')
  const remove = []
  for (const p of runtimeProfiles) {
    p.services.http = 'network-' + p.id
    remove.push(services.provide('http', { fetch: () => p.id }, p.services.http, true))
    services.provide('voice', { speak: () => ({ file: p.id }) }, p.services.voice, true)
  }
  const ctx = createPluginContext({
    id: 'consumer', instanceId: 'consumer', log: {}, settings: () => ({}), http: {},
    onDispose: fn => { t.after(fn); return fn },
  }, { services, rootConfig: () => ({ runtimeProfiles }) })
  const storageKey = JSON.stringify(['consumer', 'a'])
  assert.deepEqual(ctx.storageScopes(), ['consumer', storageKey])
  assert.deepEqual(ctx.profileScope(target('a')), { id: 'a', partition: 'a', storageKey })
  assert.deepEqual(ctx.profileScope(target('b')), { id: 'b', partition: '', storageKey: 'consumer' })
  const { fetch } = ctx.http
  assert.equal(fetch(), 'default')
  await ctx.withProfile(target('a'), async () => {
    assert.equal(ctx.profileScope().storageKey, storageKey)
    const retained = ctx.http
    assert.equal(await ctx.get('tts').speak(), 'a')
    assert.equal(fetch(), 'a')
    await ctx.withProfile(target('b'), async () => {
      assert.equal(fetch(), 'b')
      assert.equal(retained.fetch(), 'b')
      assert.equal(await ctx.require('tts').speak(), 'b')
    })
    assert.equal(fetch(), 'a')
    remove[0]()
    assert.throws(() => fetch(), /不可用/)
  })
  assert.equal(fetch(), 'default')
})

async function proxy(t, id) {
  const server = createServer()
  const sockets = new Set()
  server.on('connect', (req, socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
    if (req.url !== 'profile.invalid:80') return socket.destroy()
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 1\r\nConnection: close\r\n\r\n' + id))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close() })
  return 'http://127.0.0.1:' + server.address().port
}

test('同一沙盒适配器两个群同时触发不同人格、社区语音和本地 CONNECT 代理', async t => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-profiles-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  const seen = []
  const fake = createFakeDsh({ brain: async ({ persona, text }) => {
    const id = text.includes('问题甲') ? 'a' : 'b'
    seen.push([id, persona])
    await delay(id === 'a' ? 150 : 50)
    return '<message><voice>测试语音' + (id === 'a' ? '甲' : '乙') + '</voice></message>'
  } })
  t.after(() => {
    fake.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  const { savePersona } = await import('../../src/persona/personas.ts')
  const modules = { voice: { enabled: false } }
  const runtimeProfiles = []
  for (const id of ['a', 'b']) {
    const plugin = 'speaker-' + id
    modules[plugin] = { enabled: true }
    runtimeProfiles.push(profile(id, await proxy(t, id)))
    runtimeProfiles.at(-1).services.probe = plugin
    savePersona('role' + id, { name: '测试角色' + id, body: '专属人格' + id })
    const folder = join(root, 'modules', plugin)
    mkdirSync(folder, { recursive: true })
    const file = join(root, id + '.wav')
    const bytes = buildWav(new Int16Array(1600).fill(id.charCodeAt(0)), 16000)
    writeFileSync(join(folder, 'package.json'), JSON.stringify({
      name: plugin, type: 'module', main: 'index.mjs', aurabot: { api: 3, provides: ['voice'], requires: ['http'] },
    }))
    writeFileSync(join(folder, 'index.mjs'), [
      "import { appendFileSync, writeFileSync } from 'node:fs'",
      'export function apply(ctx) {',
      'const http = ctx.http',
      "ctx.provide('probe', { name: ctx.instanceId }, { profile: true })",
      "const probe = ctx.lazy('probe')",
      "ctx.provide('voice', { async speak(text) {",
      "if (probe.name !== ctx.instanceId || 'speaker-' + ctx.profileId !== ctx.instanceId || JSON.parse(ctx.botScope().key)[2] !== ctx.profileId) throw Error('插件作用域错误')",
      "const response = await http.fetch('http://profile.invalid/test', { signal: AbortSignal.timeout(3000) })",
      'const route = await response.text()',
      'appendFileSync(' + JSON.stringify(join(root, 'routes')) + ', JSON.stringify([ctx.instanceId, text, route]) + "\\n")',
      'writeFileSync(' + JSON.stringify(file) + ', Buffer.from(' + JSON.stringify(bytes.toString('base64')) + ', "base64"))',
      'return { file: ' + JSON.stringify(file) + ', engine: ctx.instanceId }',
      '} }, { profile: true })',
      '}',
    ].join('\n'))
  }
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    enabled: true, modules, runtimeProfiles, voice: { enabled: false },
    owners: [{ platform: 'sandbox', userId: '10001' }],
    inboundAccess: { groups: ['a','b'].map(id => ({ platform: 'sandbox', id })) },
    group: { proactiveEnabled: false, engagedEnabled: false, interjectChance: 0 },
    chat: { maxInputWaitSec: 1 },
  }))
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  let state
  for (let i = 0; i < 130; i++) {
    state = await (await fake.call('/sandbox/status')).json()
    if (state.connected) break
    await delay(75)
  }
  assert.equal(state.botId, botId)
  const { self } = await (await fetch(state.url + '/_sandbox/state')).json()
  await Promise.all(['a', 'b'].map(async channelId => {
    const response = await fetch(state.url + '/_sandbox/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'group', channelId, userId: '10001', userName: '小林',
        text: '@' + self.name + ' 问题' + (channelId === 'a' ? '甲' : '乙') }),
    })
    assert.ok(response.ok)
  }))
  const path = join(root, 'routes')
  const rows = () => existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map(s => JSON.parse(s)) : []
  for (let i = 0; i < 180 && rows().length < 2; i++) await delay(75)
  let sent = []
  for (let i = 0; i < 50 && sent.length < 2; i++) {
    await delay(75)
    sent = (await (await fetch(state.url + '/_sandbox/state')).json()).messages.filter(m => m.direction === 'out')
  }
  assert.ok(!fake.logs.some(line => line.includes('模块「语音」已启动')))
  t.diagnostic(JSON.stringify({ seen, routes: rows(), sent: sent.map(m => [m.channelId, m.content.slice(0,100)]) }))
  assert.equal(sent.length, 2)
  for (const msg of sent) {
    const path = msg.content.match(/\/_sandbox\/assets\/[\w-]+/)?.[0]
    assert.ok(path)
    const audio = Buffer.from(await (await fetch(state.url + path)).arrayBuffer())
    assert.deepEqual(audio, readFileSync(join(root, msg.channelId + '.wav')))
  }
  assert.equal(seen.length, 2)
  assert.equal(new Set(fake.turns.map(t => t.sessionId)).size, 2)
  for (const [id, text] of seen) {
    assert.ok(text.includes('专属人格' + id))
    assert.ok(!text.includes('专属人格' + (id === 'a' ? 'b' : 'a')))
  }
  assert.deepEqual(rows().sort(), [['speaker-a','测试语音甲','a'],['speaker-b','测试语音乙','b']])
  const panel = await (await fake.call('/panel/state')).json()
  assert.ok(panel.modules.some(m => m.id === 'group-roles' && m.enabled))
  const groups = (await fake.call('/group-roles/groups?platform=sandbox&botId=sandbox-bot')).json()
  assert.ok(Array.isArray(groups.groups) || groups.message)
  assert.deepEqual(panel.profileServices.find(s => s.name === 'voice').providers.sort(), ['speaker-a','speaker-b'])
  const routes = panel.config.runtimeProfiles
  const original = fake.turns.find(turn => turn.userText.includes('问题甲')).sessionId
  async function switchAndSend(text) {
    const saved = await (await fake.call('/save', { runtimeProfiles: routes })).json()
    assert.ok(saved.ok, saved.message)
    const reply = await fetch(state.url + '/_sandbox/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'group', channelId: 'a', userId: '10001', userName: '小林', text: '@' + self.name + ' ' + text }),
    })
    assert.ok(reply.ok)
    for (let i = 0; i < 160 && !fake.turns.some(turn => turn.userText.includes(text)); i++) await delay(75)
    return fake.turns.find(turn => turn.userText.includes(text)).sessionId
  }
  routes[0].proxy = routes[1].proxy
  assert.equal(await switchAndSend('问题甲切换代理'), original)
  for (let i = 0; i < 50 && rows().length < 3; i++) await delay(75)
  assert.deepEqual(rows()[2], ['speaker-a','测试语音甲','b'])
  routes[0].persona = 'roleb'
  const switched = await switchAndSend('改用另一个角色')
  assert.notEqual(switched, original)
  assert.notEqual(switched, fake.turns.find(turn => turn.userText.includes('问题乙')).sessionId)
  assert.ok(seen.at(-1)[1].includes('专属人格b'))
  for (let i = 0; i < 50 && rows().length < 4; i++) await delay(75)
  assert.deepEqual(rows()[3], ['speaker-a','测试语音乙','b'])
})

test('独立群继承机器人服务和配置，插件写入只拆分目标绑定', async t => {
  const base = profile('base', 'http://localhost:8123')
  base.bindings[0].groupId = ''
  const shared = { ...profile('shared'), persona: '', services: {}, bindings: [
    { platform: 'sandbox', botId, groupId: 'a' }, { platform: 'sandbox', botId, groupId: 'b' },
  ] }
  let cfg = normalize({ runtimeProfiles: [base, shared], botOverrides: { consumer: {
    [profileKey('base')]: { platform: '@profile', botId: 'base', config: { volume: 5, voice: 'base' } },
    [profileKey('shared')]: { platform: '@profile', botId: 'shared', config: { voice: 'shared' } },
  } } })
  const ctx = createPluginContext({
    id: 'consumer', log: {}, settings: () => ({}), http: {},
    onDispose: fn => { t.after(fn); return fn },
    setConfig: fn => { cfg = normalize(fn(cfg)) },
  }, { services: new ServiceRegistry(), rootConfig: () => cfg })
  ctx.updateGroupConfig(target('a'), { volume: 9 })
  const config = id => bindProfile(cfg, target(id))(() => configForBot(cfg, 'consumer', target(id)))
  assert.deepEqual(config('a'), { voice: 'shared', volume: 9 })
  assert.deepEqual(config('b'), { voice: 'shared', volume: 5 })
  assert.equal(boundPersona(cfg, target('a')), 'rolebase')
  ctx.updateGroupConfig(target('a'), null)
  assert.deepEqual(config('a'), { voice: 'base', volume: 5 })
  assert.throws(() => ctx.updateGroupConfig({ ...target('a'), type: 'private' }, {}))
})

test('面板拆分共享角色时保留服务密钥，其他群仍沿用原绑定', async () => {
  const { editBinding } = await import('../../src/core/config/runtime-profiles.ts')
  const shared = profile('shared')
  shared.bindings.push({ platform: 'sandbox', botId, groupId: 'b' })
  const cfg = normalize({ runtimeProfiles: [shared], botOverrides: { voice: {
    [profileKey(shared.id)]: { platform: '@profile', botId: shared.id, config: { fishApiKey: 'private-token' } },
  } } })
  const draft = editBinding(publicConfig(cfg), shared.bindings[0], { persona: 'new' }, '独立')
  assert.ok(!JSON.stringify(draft.botOverrides).includes('private-token'))
  const next = mergeFromPanel(cfg, { runtimeProfiles: draft.runtimeProfiles, botOverrides: draft.botOverrides })
  for (const id of ['shared', 'b']) {
    const room = target(id)
    assert.equal(bindProfile(next, room)(() => configForBot(next, 'voice', room).fishApiKey), 'private-token')
    assert.equal(boundPersona(next, room), id === 'b' ? 'roleshared' : 'new')
  }
})
