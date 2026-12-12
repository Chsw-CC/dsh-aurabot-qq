import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  loadConfig,
  saveConfig,
  mergeFromPanel,
  normalize,
  ownerAuthorizationRevision,
  publicConfig,
} from '../../src/core/config/index.ts'
import { isOwnerOf, ownerId, setOwnerBots } from '../../src/core/config/owners.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('主人按平台与实例区分，面板换主人保留其他平台与限实例条目', (t) => {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-owners-'))
  const oldDir = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (oldDir === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = oldDir
    cleanupDir(dir)
  })
  const file = join(dir, 'config.json')
  writeFileSync(
    file,
    JSON.stringify({
      owners: [
        { platform: 'qq', userId: '123' },
        { platform: 'qq', userId: '456' },
      ],
    }),
  )
  const cfg = loadConfig()
  assert.equal(ownerId(cfg), '123')
  assert.deepEqual(
    cfg.owners.map((row) => row.userId),
    ['123', '456'],
  )
  assert.equal(isOwnerOf(cfg, '123', 'matrix'), false)
  const matrix = { platform: 'matrix', botId: 'work', userId: '@Alice:chat' }
  const mixed = saveConfig({ ...cfg, owners: [...cfg.owners, matrix] }, cfg)
  assert.equal(
    isOwnerOf(mixed, { platform: 'matrix', bot: { id: 'work' }, userId: matrix.userId }),
    true,
  )
  assert.equal(isOwnerOf(mixed, matrix.userId, 'matrix', 'home'), false)
  assert.equal(isOwnerOf(mixed, matrix.userId, 'matrix'), false)
  const revision = ownerAuthorizationRevision(mixed)
  assert.ok(revision)
  const reordered = saveConfig(
    { ...mixed, owners: [matrix, ...cfg.owners].map((row) => ({ ...row, note: '备注' })) },
    mixed,
  )
  assert.equal(ownerAuthorizationRevision(reordered), revision)
  const rebound = saveConfig(
    { ...mixed, owners: [...cfg.owners, { ...matrix, botId: 'home' }] },
    reordered,
  )
  assert.notEqual(ownerAuthorizationRevision(rebound), revision)
  const revoked = saveConfig({ ...rebound, owners: cfg.owners }, rebound)
  const regranted = saveConfig(mixed, revoked)
  assert.notEqual(ownerAuthorizationRevision(regranted), revision)
  assert.equal(ownerAuthorizationRevision(loadConfig()), ownerAuthorizationRevision(regranted))
  const changed = saveConfig(
    mergeFromPanel(mixed, { owners: [{ platform: 'qq', userId: '789' }, matrix] }),
    mixed,
  )
  assert.equal(ownerId(changed), '789')
  assert.equal(isOwnerOf(changed, matrix.userId, 'matrix', 'work'), true)
  assert.equal(isOwnerOf(changed, '123', 'qq'), false)
  assert.equal(isOwnerOf(changed, '789'), false)
  saveConfig(mergeFromPanel(changed, { owners: [] }), changed)
  assert.deepEqual(loadConfig().owners, [])
  assert.equal(ownerId(loadConfig()), '')
})

test('只有宿主登记的沙盒机器人给 Admin 主人权限', (t) => {
  t.after(
    setOwnerBots(
      () => [],
      (platform, bot) => platform === 'sandbox' && bot === 'local',
    ),
  )
  assert.equal(isOwnerOf({}, 'admin', 'sandbox', 'local'), true)
  assert.equal(isOwnerOf({}, 'visitor', 'sandbox', 'local'), false)
  assert.equal(isOwnerOf({}, 'visitor', 'external', 'local'), false)
  assert.equal(isOwnerOf({}, 'visitor', 'sandbox', 'other'), false)
})

test('凭据按插件实例遮罩与回填，离线未知插件配置只留在服务端', () => {
  const schemas = new Map([
    ['transport', [{ key: 'endpoint' }, { key: 'token', type: 'password' }]],
  ])
  const cfg = normalize({
    ext: {
      transport: {
        token: 'primary-fixture',
        instances: [
          { id: 'a', config: { endpoint: 'one', token: 'a-fixture' } },
          { id: 'b', config: { endpoint: 'two', token: 'b-fixture' } },
        ],
      },
      disabled: { other: 'offline-fixture' },
    },
  })
  const form = publicConfig(cfg, schemas)
  assert.doesNotMatch(JSON.stringify(form), /-fixture/)
  const rows = form.ext.transport.instances.reverse()
  rows[0].config.endpoint = 'edited'
  rows[1].config.token = null
  rows.push({ id: 'c', config: { token: '' } })
  const next = mergeFromPanel(cfg, form, schemas)
  assert.equal(next.ext.transport.token, 'primary-fixture')
  assert.deepEqual(
    next.ext.transport.instances.map((row) => row.config.token),
    ['b-fixture', '', undefined],
  )
  assert.equal(next.ext.disabled.other, 'offline-fixture')
  assert.equal(cfg.ext.transport.instances[0].config.token, 'a-fixture')
})
