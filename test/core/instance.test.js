import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
