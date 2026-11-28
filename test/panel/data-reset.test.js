import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'

test('重置可撤销，重启后从默认配置启动并保留可恢复的完整原目录', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-reset-'))
  const dir = join(root, 'data')
  mkdirSync(dir)
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  let host
  t.after(() => {
    host?.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(root)
  })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ modelConfirmed: true, owners: [{ platform: 'test', userId: 'example' }] }))
  mkdirSync(join(dir, 'personal-notes'))
  writeFileSync(join(dir, 'personal-notes', 'record'), 'original')
  writeFileSync(join(root, 'external'), 'untouched')
  const { apply } = await import('../../packages/app/index.ts')
  const start = async () => {
    host = createFakeDsh({ brain: async () => '' })
    await apply(host.ctx).ready
  }
  await start()
  const reset = async data => (await host.call('/data/reset', data)).json()
  assert.equal((await reset()).pending, false)
  assert.equal((await reset({ confirmation: '重置' })).ok, false)
  assert.equal((await reset({ confirmation: '重置全部数据' })).pending, true)
  assert.equal((await reset({ cancel: true })).pending, false)
  assert.equal((await reset({ confirmation: '重置全部数据' })).pending, true)
  assert.equal(readFileSync(join(dir, 'personal-notes', 'record'), 'utf8'), 'original')
  host.dispose()
  host = undefined
  await start()
  const config = (await host.call('/panel/config')).json().config
  assert.deepEqual(config.owners, [])
  assert.equal(config.modelConfirmed, false)
  assert.equal((await reset()).pending, false)
  assert.equal(existsSync(join(dir, 'personal-notes')), false)
  const archives = readdirSync(root).filter(name => name.startsWith('data-before-reset-'))
  assert.equal(archives.length, 1)
  const archive = join(root, archives[0])
  assert.equal(readFileSync(join(archive, 'personal-notes', 'record'), 'utf8'), 'original')
  assert.equal(JSON.parse(readFileSync(join(archive, 'config.json'), 'utf8')).owners[0].userId, 'example')
  assert.equal(readFileSync(join(root, 'external'), 'utf8'), 'untouched')
})
