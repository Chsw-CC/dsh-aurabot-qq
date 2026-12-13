import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { rename, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { clearV1, legacyRoot, v1Inventory } from '../../src/core/store/migrations/v1-archive.ts'

function fixture(t) {
  const host = mkdtempSync(join(tmpdir(), 'aurabot-v1-archive-'))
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

function writeLegacy(base) {
  mkdirSync(join(base, 'personas'), { recursive: true })
  writeFileSync(join(base, 'personas/old.md'), '# 旧人格')
  writeFileSync(join(base, 'config.json'), '{"persona":{"current":"old"}}')
  writeFileSync(join(base, 'memory.sqlite'), 'memory')
  mkdirSync(join(base, 'chatlog'), { recursive: true })
  writeFileSync(join(base, 'chatlog/2026-01-01.json'), '[]')
  mkdirSync(join(base, 'douyin/media'), { recursive: true })
  writeFileSync(join(base, 'douyin/media/a.bin'), 'video')
  mkdirSync(join(base, 'modules-data/livin'), { recursive: true })
  writeFileSync(join(base, 'modules-data/livin/livin.json'), '{}')
  mkdirSync(join(base, 'modules-data/pet/app/resources'), { recursive: true })
  writeFileSync(join(base, 'modules-data/pet/app/main.js'), '// pet')
  // 真实环境里这个文件是 Electron 的 default_app.asar，被宿主进程占用；测试里换扩展名，
  // 避免 Electron 运行时把测试夹具当成 asar 包解析。
  writeFileSync(join(base, 'modules-data/pet/app/resources/default_app.locked'), 'asar')
}

// 模拟 Windows：被占用的文件无法改名，含该文件的各级父目录同样无法改名。
function lockedMove(locked) {
  return async (from, to) => {
    const inside = locked.startsWith(from + sep) || from === locked
    if (inside && (from === locked || (await stat(from)).isDirectory()))
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    return rename(from, to)
  }
}

test('v1 清单覆盖抖音、小红书、小黑盒、gateway 等模块媒体目录', async (t) => {
  const base = fixture(t)
  writeLegacy(base)
  assert.equal(legacyRoot(), base)
  const inventory = await v1Inventory()
  assert.equal(inventory.count, 8)
  for (const name of ['douyin', 'modules-data', 'chatlog', 'personas']) {
    assert.ok(inventory.names.includes(name), name)
    assert.ok(inventory.backupNames.includes(name), name)
  }
})

test('单个文件被占用时仍清掉其余文件，并报告被占用的路径', async (t) => {
  const base = fixture(t)
  writeLegacy(base)
  mkdirSync(join(base, 'v2/config'), { recursive: true })
  writeFileSync(join(base, 'v2/config/global.json'), '{}')
  const locked = join(base, 'modules-data/pet/app/resources/default_app.locked')
  const result = await clearV1(await v1Inventory(), lockedMove(locked))
  assert.deepEqual(result.blocked, ['modules-data/pet/app/resources/default_app.locked'])
  assert.equal(result.cleared, 7)
  assert.deepEqual(readdirSync(base).sort(), ['modules-data', 'v2'])
  assert.deepEqual(readdirSync(join(base, 'modules-data')).sort(), ['pet'])
  assert.equal(existsSync(join(base, 'modules-data/pet/app/main.js')), false)
  assert.equal(existsSync(locked), true)
  // 未删除的条目仍在清单里，残留文件不会让旧数据入口悄悄消失
  assert.equal((await v1Inventory()).count, 1)
})

test('目录本身被占用时逐项推进，能搬空的目录会被移除', async (t) => {
  const base = fixture(t)
  writeLegacy(base)
  const locked = join(base, 'modules-data')
  const result = await clearV1(await v1Inventory(), lockedMove(locked))
  assert.deepEqual(result.blocked, [])
  assert.equal(result.cleared, 8)
  assert.deepEqual(readdirSync(base), [])
})

test('没有占用时清空全部 V1 条目并保留 v2', async (t) => {
  const base = fixture(t)
  writeLegacy(base)
  mkdirSync(join(base, 'v2/config'), { recursive: true })
  writeFileSync(join(base, 'v2/config/global.json'), '{}')
  const result = await clearV1(await v1Inventory())
  assert.deepEqual(result, { cleared: 8, blocked: [] })
  assert.deepEqual(readdirSync(base), ['v2'])
  assert.equal((await v1Inventory()).count, 0)
})
