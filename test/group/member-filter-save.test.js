import { test, before, after } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
let dir, fake, app
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'aurabot-filter-save-'))
  process.env.AURABOT_DATA_DIR = dir
  process.env.AURABOT_WORKSPACE = join(dir, 'ws')
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({
      enabled: false,
      setupDone: true,
      owners: [{ platform: 'qq', userId: '10000001' }],
      onebot: {},
    }),
  )
  fake = createFakeDsh({ brain: async () => 'unused' })
  app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
})
after(() => {
  fake?.dispose()
  cleanupDir(dir)
})
const save = async (body) => (await fake.call('/save', body)).json()
test('旧面板不能写入隐藏名单，改动必须经过平台黑名单', async () => {
  const initial = structuredClone(app.getConfig())
  const obsolete = await save({ memberFilter: { enabled: true, rules: [] }, enabled: true })
  assert.equal(obsolete.code, 'obsolete_member_filter')
  assert.deepEqual(app.getConfig(), initial)
  const invalid = await save({
    inboundAccess: {
      ...initial.inboundAccess,
      blockedUsers: [{ platform: '*', id: 'user', channels: {} }],
    },
  })
  assert.equal(invalid.code, 'invalid_inbound_access')
  const inboundAccess = {
    ...initial.inboundAccess,
    blacklistEnabled: true,
    blockedUsers: [{ platform: 'sample', id: 'user', channels: ['room-general'] }],
  }
  assert.equal((await save({ inboundAccess })).ok, true)
  assert.deepEqual(app.getConfig().inboundAccess, inboundAccess)
})
