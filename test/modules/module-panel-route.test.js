import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'

test(
  '模块声明 panel 路由复用完整管理闸，普通客户端路由保持原有边界，重载可撤销元数据',
  { timeout: 15000 },
  async (t) => {
    const dir = tempV2Dir(join(tmpdir(), 'aurabot-module-panel-'))
    const old = { data: process.env.AURABOT_DATA_DIR, workspace: process.env.AURABOT_WORKSPACE }
    process.env.AURABOT_DATA_DIR = dir
    process.env.AURABOT_WORKSPACE = join(dir, 'workspace')
    const moduleDir = join(dir, 'modules', 'route-probe')
    mkdirSync(moduleDir, { recursive: true })
    writeFileSync(
      join(moduleDir, 'package.json'),
      JSON.stringify({ name: 'route-probe', main: 'index.mjs', aurabot: { api: 3 } }),
    )
    writeFileSync(
      join(moduleDir, 'index.mjs'),
      `export const name = 'route-probe'
    export function apply(ctx) {
      ctx.server.get('/manage', () => ({ ok: true, managed: true }))
      ctx.server.get('/client', () => ({ ok: true, client: true }), { access: null })
      ctx.server.post('/client', () => ({ ok: true, edited: true }))
    }`,
    )
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({
        enabled: true,
        setupDone: true,
        modules: { 'route-probe': { enabled: true } },
        owners: [{ platform: 'qq', userId: '10001' }],
        voice: { enabled: false },
        onebot: {},
      }),
    )
    const fake = createFakeDsh({ brain: async () => '' })
    t.after(async () => {
      fake.dispose()
      await new Promise(setImmediate)
      for (const [key, value] of [
        ['AURABOT_DATA_DIR', old.data],
        ['AURABOT_WORKSPACE', old.workspace],
      ]) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      cleanupDir(dir)
    })
    const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
    await app.ready
    const path = '/ext/route-probe/manage'
    assert.equal((await fake.call(path)).status, 200)
    assert.equal(
      (await fake.call(path, undefined, {}, '127.0.0.1')).json().managed,
      true,
      JSON.stringify(app.modules.status().find((m) => m.id === 'route-probe')),
    )
    assert.equal((await fake.call(path, undefined, {}, '203.0.113.7')).status, 403)
    assert.equal(
      (await fake.call(path, undefined, { 'x-forwarded-for': '127.0.0.1' }, '203.0.113.7')).status,
      403,
    )
    assert.equal(
      (await fake.call(path, undefined, { host: 'evil.example' }, '127.0.0.1')).status,
      403,
    )
    assert.equal(
      (await fake.call(path, {}, { origin: 'https://evil.example' }, '127.0.0.1')).status,
      403,
    )
    assert.equal(
      (await fake.call('/ext/route-probe/client', undefined, {}, '203.0.113.7')).json().client,
      true,
    )
    const publicPath = '/ext/route-probe/client'
    assert.equal((await fake.call(publicPath, {}, {}, '203.0.113.7')).status, 403)
    assert.equal((await fake.call(publicPath, {}, {}, '127.0.0.1')).json().edited, true)
    assert.equal((await fake.call(path, {}, {}, '127.0.0.1')).status, 405)
    assert.equal(app.modules.routeAccess('/aurabot/api' + path), 'panel')
    app.modules.stop('route-probe')
    assert.equal(app.modules.routeAccess('/aurabot/api' + path), null)
    assert.equal(app.modules.hasRoute('/aurabot/api' + path), false)
  },
)
