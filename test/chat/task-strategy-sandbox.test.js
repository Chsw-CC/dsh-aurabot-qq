import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

test('主人在同一沙盒会话热切换任务策略，授权变更立即生效', async t => {
  const old = process.env.AURABOT_DATA_DIR
  const root = tempV2Dir(join(tmpdir(), 'task-strategy-'))
  process.env.AURABOT_DATA_DIR = root
  const checks = []
  const fake = createFakeDsh({ brain: async ({ toolNames }) => {
    const agent = [...fake.agents.values()].find(a => a.tools.size)
    const denied = [...fake.ctx.guards].map(guard => guard({ agent, name: 'bash' })).filter(Boolean)
    checks.push([toolNames.includes('aura-tool-task'), !denied.length, denied])
    return '<message>测试完成</message>'
  } })
  t.after(async () => {
    await fake.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
  })
  const file = join(root, 'config.json')
  writeFileSync(file, JSON.stringify({
    enabled: true, workspaceDir: join(root, 'work'), owners: [{ platform: 'sandbox', userId: 'admin' }],
    ownerLevel: 'full', chat: { maxInputWaitSec: 1, seedHistory: false },
    stickers: { enabled: false, collect: false }, voice: { enabled: false },
  }))
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  async function wait(read) {
    for (let i = 0; i < 150; i++) {
      const r = await read()
      if (r) return r
      await delay(100)
    }
    assert.fail(JSON.stringify({ checks, logs: fake.logs.slice(-8) }).slice(-1300))
  }
  const url = await wait(async () => {
    const s = (await fake.call('/sandbox/status')).json()
    return s.connected && s.url
  })
  assert.equal((await fake.call('/save', { taskStrategy: 'main' })).json().ok, false)
  fake.ctx.provide('connection', { admit: () => ({ peer: { principal: { kind: 'owner' } } }) })
  for (const [mode, delegation, direct] of [
    ['delegate', true, false], ['auto', true, true], ['main', false, true], ['delegate', true, false],
  ]) {
    const saved = (await fake.call('/save', { taskStrategy: mode, timeZone: 'Asia/Shanghai' })).json()
    assert.ok(saved.ok, saved.message)
    const config = app.getConfig()
    assert.equal(config.timeZone, 'Asia/Shanghai')
    assert.equal(config.taskStrategy, mode)
    const n = checks.length
    const response = await fetch(url + '/_sandbox/send', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'private', channelId: 'admin', userId: 'admin', text: '检查任务 ' + n }) })
    assert.equal(response.status, 200)
    await wait(async () => (await (await fetch(url + '/_sandbox/state')).json()).messages
      .filter(m => m.direction === 'out').length > n)
    assert.deepEqual(checks[n].slice(0, 2), [delegation, direct], mode + JSON.stringify(checks))
  }
})
