import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { tempV2Dir } from '../helpers/v2-data.js'

const OWNER = '10000001'

let fake
let api
let dataDir

before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-csrf-'))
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
  await api.ready
  assert.ok(api.getConfig().owners.some((owner) => owner.userId === OWNER), '已加载测试配置')
})

after(async () => {
  try {
    fake.dispose()
  } catch (e) {}
  try {
    await api?.dispose?.()
  } catch (e) {}
})

test('CSRF：恶意 Origin 的写请求必须 403（复审 P1-1 回归）', async () => {
  const r = await fake.call(
    '/save',
    { ownerName: '攻击者' },
    {
      host: '127.0.0.1:5099',
      origin: 'https://evil.example',
      'content-type': 'application/json',
    },
    '127.0.0.1',
  )
  assert.equal(r.status, 403, '恶意 Origin 的 /save 必须被 CSRF 闸拦下')
  assert.match(String(r.raw() || ''), /跨站/, '拒绝理由要写明是跨站')
})

test('CSRF：Sec-Fetch-Site: cross-site 也必须 403（不带 Origin 的变体）', async () => {
  const r = await fake.call(
    '/save',
    { ownerName: '攻击者' },
    {
      host: '127.0.0.1:5099',
      'sec-fetch-site': 'cross-site',
      'content-type': 'application/json',
    },
    '127.0.0.1',
  )
  assert.equal(r.status, 403, 'cross-site 的 Sec-Fetch-Site 必须拦')
})

test('CSRF：同源请求照常放行（本机面板不被误伤）', async () => {
  const r = await fake.call(
    '/save',
    { ownerName: '主人' },
    {
      host: '127.0.0.1:5099',
      origin: 'http://127.0.0.1:5099',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    '127.0.0.1',
  )
  assert.equal(r.status, 200, '同源写请求放行')
  assert.equal(r.json().ok, true, '同源写请求应保存成功')
})

test('CSRF：无 Origin/Sec-Fetch-Site 的客户端（curl 等）不受 CSRF 闸影响', async () => {
  const r = await fake.call(
    '/save',
    { ownerName: '脚本' },
    { host: '127.0.0.1:5099', 'content-type': 'application/json' },
    '127.0.0.1',
  )
  assert.equal(r.status, 200, '无浏览器头的写请求不被 CSRF 误拦')
  assert.equal(r.json().ok, true, '无浏览器头的写请求应保存成功')
  assert.equal(api.getConfig().ownerName, '脚本')
})

test('CSRF：/open/* 带正确密钥跨机放行（复审 P1-2 回归：上轮被面板闸误拦）', async () => {
  api.setConfig({ ...api.getConfig(), bridge: { ...api.getConfig().bridge, http: true } })
  const t = await fake.call('/bridge/token', null, { host: '127.0.0.1:5099' })
  const token = t.json().token
  assert.ok(token, '联动密钥拿到了')

  const r = await fake.call('/open/info', null, { authorization: 'Bearer ' + token }, '203.0.113.7')
  assert.equal(r.status, 200, '面板闸不再拦 /open/*（豁免生效）')
  assert.equal(r.json().ok, true, '正确密钥：业务放行')

  const bad = await fake.call('/open/info', null, { authorization: 'Bearer wrong' }, '203.0.113.7')
  assert.equal(bad.json().ok, false, '错误密钥业务层拒绝')
  api.setConfig({ ...api.getConfig(), bridge: { ...api.getConfig().bridge, http: false } })
})

test('Host 允许名单：rebind 域名的 GET 请求必须 403（复审 2·P1-1 回归）', async () => {
  const paths = ['/state', '/logs', '/commands']
  for (const p of paths) {
    const r = await fake.call(p, null, { host: 'evil.example' }, '127.0.0.1')
    assert.equal(r.status, 403, `${p} 的异常 Host 必须拒绝`)
  }

  const ok1 = await fake.call('/state', null, { host: '127.0.0.1:5099' }, '127.0.0.1')
  assert.equal(ok1.status, 200, '回环 Host 正常')
  const ok2 = await fake.call('/state', null, { host: 'localhost:5099' }, '127.0.0.1')
  assert.equal(ok2.status, 200, 'localhost 正常')
  const tokenEvil = await fake.call('/bridge/token', null, { host: 'evil.example' }, '127.0.0.1')
  assert.equal(tokenEvil.status, 403, '/bridge/token 的异常 Host 必须拒绝')
})

test('Host 允许名单：IPv6 回环带端口的 Host 必须放行（复审 3·小建议回归）', async () => {
  const r = await fake.call('/state', null, { host: '[::1]:5099' }, '127.0.0.1')
  assert.equal(r.status, 200, 'IPv6 回环 `[::1]:5099` 是本机面板，必须放行')

  const evil = await fake.call('/state', null, { host: 'evil.example' }, '127.0.0.1')
  assert.equal(evil.status, 403, '异常 Host 依旧拒绝')
})

test('模块 prefix 路由也过 CSRF（复审 2·P1-2 回归）', async () => {
  const r = await fake.call(
    '/nonexistent-module/run',
    {},
    {
      origin: 'https://evil.example',
      'content-type': 'application/json',
    },
    '127.0.0.1',
  )
  assert.equal(r.status, 403, '模块 prefix 路由的跨站 POST 必须被 CSRF 拦下（先于路由匹配）')
  assert.match(String(r.raw() || ''), /跨站/, '拒绝理由是 CSRF')
})
