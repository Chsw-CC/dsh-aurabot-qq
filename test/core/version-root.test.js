import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  readdirSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { prepareStorage, storageRoot } from '../../src/core/store/layout.ts'
import { dataDir } from '../../src/core/store/index.ts'
import { applyPendingReset, scheduleReset } from '../../packages/app/backup/reset.ts'

function fixture(t) {
  const host = mkdtempSync(join(tmpdir(), 'aurabot-version-home-'))
  const base = join(host, 'plugins-data', 'aurabot')
  mkdirSync(base, { recursive: true })
  const { DSH_HOME, AURABOT_DATA_DIR } = process.env
  process.env.DSH_HOME = host
  delete process.env.AURABOT_DATA_DIR
  t.after(() => {
    for (const [k, v] of Object.entries({ DSH_HOME, AURABOT_DATA_DIR })) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    rmSync(host, { recursive: true, force: true })
  })
  return base
}
test('v1 可独立回退，首次启动和重置均只写入 v2', (t) => {
  const base = fixture(t)
  writeFileSync(join(base, 'config.json'), '{"owner":"v1"}')
  prepareStorage()
  assert.equal(storageRoot(), join(base, 'v2'))
  assert.equal(existsSync(dataDir('config.json')), false)
  writeFileSync(join(storageRoot(), 'config/global.json'), '{}')
  writeFileSync(dataDir('sandbox-record'), 'v2 only')
  scheduleReset(false)
  applyPendingReset()
  prepareStorage()
  assert.deepEqual(readdirSync(base).sort(), ['config.json', 'v2'])
  assert.equal(readFileSync(join(base, 'config.json'), 'utf8'), '{"owner":"v1"}')
  assert.equal(existsSync(dataDir('sandbox-record')), false)
})
test('首个取路径调用独立复制旧 v2 配置和数据库，断开写入后不再重新导入', (t) => {
  const base = fixture(t)
  process.env.AURABOT_DATA_DIR = base
  for (const name of ['config', 'data/framework', 'logs', 'mappings'])
    mkdirSync(join(base, name), { recursive: true })
  writeFileSync(join(base, 'config/.layout-v2'), '2\n')
  writeFileSync(join(base, 'config/global.json'), '{"enabled":true}')
  writeFileSync(join(base, 'data/framework/dev-build.pid'), '123')
  writeFileSync(join(base, 'mappings/owned-sessions.jsonl'), 'history')
  const pluginHome = join(base, 'data/homes/example')
  const pluginData = join(base, 'data/plugins/@local/example')
  for (const dir of [pluginHome, pluginData]) mkdirSync(dir, { recursive: true })
  symlinkSync(
    pluginData,
    join(pluginHome, 'data'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  writeFileSync(join(pluginData, 'record'), 'from old v2')
  const old = new DatabaseSync(join(base, 'data/framework/example.sqlite'))
  let fresh
  try {
    old.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE sample (label TEXT); INSERT INTO sample VALUES ('before')",
    )
    fresh = new DatabaseSync(dataDir('example.sqlite'), { open: true })
    assert.equal(fresh.prepare('SELECT label FROM sample').get().label, 'before')
    prepareStorage()
    fresh.exec("UPDATE sample SET label='after'")
    assert.equal(old.prepare('SELECT label FROM sample').get().label, 'before')
  } finally {
    fresh?.close()
    old.close()
  }
  assert.equal(
    readFileSync(join(storageRoot(), 'data/plugins/@local/example/record'), 'utf8'),
    'from old v2',
  )
  assert.equal(existsSync(join(storageRoot(), 'data/homes/example/data')), false)
  assert.equal(readFileSync(join(pluginHome, 'data/record'), 'utf8'), 'from old v2')
  assert.equal(existsSync(dataDir('dev-build.pid')), false)
  assert.equal(readFileSync(dataDir('owned-sessions.jsonl'), 'utf8'), 'history')
  rmSync(dataDir('owned-sessions.jsonl'))
  prepareStorage()
  assert.equal(existsSync(dataDir('owned-sessions.jsonl')), false)
  assert.equal(readFileSync(join(base, 'mappings/owned-sessions.jsonl'), 'utf8'), 'history')
  process.env.AURABOT_DATA_DIR = join(base, 'v2')
  assert.equal(storageRoot(), join(base, 'v2'))
})
