import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'

let fake
let api
let dataDir

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'aurabot-panel-gate-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', userId: String(OWNER) }],
      allow: { private: [OWNER], groups: [] },
      onebot: {},
      voice: { engine: 'windows', autoChance: 0 },
      stickers: { autoChance: 0 },
    }),
  )
  fake = createFakeDsh({ brain: async () => '嗯' })
  fake.ctx.webServer.port = 5099
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready.catch(() => {})
})

after(async () => {
  try {
    fake.dispose()
  } catch (e) {}
  try {
    await api?.dispose?.()
  } catch (e) {}
})

test('面板闸：本机（无 socket / 回环 socket）照常放行——同机零退化', async () => {
  const r = await fake.call('/panel/connections')
  assert.equal(r.status, 200, '本机直调放行（无 socket = 进程内）')
  const loop = await fake.call('/panel/connections', null, {}, '127.0.0.1')
  assert.equal(loop.status, 200, '回环 socket 直接放行')
})

test('面板闸：外网来源被 403 拦下（P1-2 回归：看 socket 不看 XFF）', async () => {
  const far = await fake.call('/panel/connections', null, {}, '203.0.113.7')
  assert.equal(far.status, 403, '外网直连面板接口必须拒绝')
  assert.match(String(far.raw() || ''), /只允许本机/, '错误信息要说明「只允许本机」与开启方式')

  const spoofed = await fake.call(
    '/panel/connections',
    null,
    { 'x-forwarded-for': '127.0.0.1' },
    '203.0.113.7',
  )
  assert.equal(spoofed.status, 403, '直连伪造 XFF 本机地址不能绕过面板闸')
})

test('面板闸：覆盖所有管理面，不只是 /panel/*（P1-1 回归）', async () => {
  const paths = ['/state', '/save', '/logs', '/modules', '/bridge/token', '/commands', '/diagnose']
  for (const p of paths) {
    const r = await fake.call(p, null, {}, '203.0.113.7')
    assert.equal(r.status, 403, `${p} 属于管理面，外网来源必须拒绝`)
  }
})

test('面板闸：/ext 与 /asset 不受限制（客户端跨机直连的正当通道）', async () => {
  const ext = await fake.call('/ext/example/status', null, {}, '203.0.113.7')
  assert.notEqual(ext.status, 403, '/ext 不该被面板闸 403（它是令牌鉴权的通道）')
  assert.ok(!/只允许本机/.test(String(ext.raw() || '')), '/ext 的拒绝理由不能是面板闸')
})
