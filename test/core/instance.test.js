import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tempV2Dir } from '../helpers/v2-data.js'
import { acquireInstance, reserveLauncher } from '../../src/core/runtime/instance.ts'

test('开发、生产和宿主共用运行锁，退出或异常退出后可重新进入', (t) => {
  const old = process.env.AURABOT_DATA_DIR
  t.after(() => {
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
  })
  process.env.AURABOT_DATA_DIR = tempV2Dir(join(tmpdir(), 'aurabot-lock-'))
  const launcher = reserveLauncher()
  assert.throws(reserveLauncher, /已有正在运行/)
  const release = acquireInstance()
  launcher()
  assert.throws(reserveLauncher, /已有正在运行/)
  assert.throws(() => acquireInstance(), /已有正在运行/)
  const another = () =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import { acquireInstance } from './src/core/runtime/instance.ts'; acquireInstance(); process.exit(17)",
      ],
      { encoding: 'utf8' },
    )
  assert.match(another().stderr, /已有正在运行/)
  release()
  assert.equal(another().status, 17)
  acquireInstance()()
})

test('kill 只停止同一数据目录的启动器，停止后锁可再次使用', async t => {
  const { once } = await import('node:events')
  const root = tempV2Dir(join(tmpdir(), 'aurabot-kill-'))
  const env = { ...process.env, AURABOT_DATA_DIR: root }
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { reserveLauncher } from './src/core/runtime/instance.ts'
    import { listenForStop } from './scripts/launcher-control.mjs'
    const release = reserveLauncher()
    listenForStop(() => { release(); process.exit(0) })
    console.log('ready')
    setTimeout(() => process.exit(17), 15000)
  `], { env, windowsHide: true })
  t.after(() => { if (child.exitCode === null) child.kill() })
  const done = once(child, 'exit')
  await once(child.stdout, 'data')
  const stop = dir => spawnSync(process.execPath, ['scripts/kill.mjs'], {
    env: { ...env, AURABOT_DATA_DIR: dir }, encoding: 'utf8', timeout: 12000,
  })
  assert.match(stop(tempV2Dir(join(tmpdir(), 'aurabot-other-'))).stdout, /没有运行/)
  assert.match(stop(root).stdout, /已停止/)
  assert.equal((await done)[0], 0)
  assert.match(stop(root).stdout, /没有运行/)
})
