import { installOwnerCommands } from '../helpers/community-commands.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'

async function until(check) {
  for (let i = 0; i < 120; i++) {
    const result = await check()
    if (result) return result
    await delay(25)
  }
  assert.fail('等待状态变化超时')
}

test('插件和机器人开关独立控制注册、外部连接与沙盒；卸载写入实时和归档日志', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-host-switch-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  installOwnerCommands(root)
  const fake = createFakeDsh({ brain: async () => '收到' })
  t.after(() => {
    fake.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(root)
  })
  const id = 'probe'
  const path = join(root, 'modules', id)
  mkdirSync(path, { recursive: true })
  writeFileSync(join(path, 'index.mjs'), `
    export const name = 'probe'
    export function apply(ctx) {
      ctx.root.update(cfg => ({ ...cfg, modules: { ...cfg.modules, chat: { enabled: true } } }))
      ctx.command('hostprobe', session => session.send('pong'))
      ctx.middleware(async (session, next) => session.content === 'hostmiddleware' ? session.send('middleware') : next())
    }
  `)
  writeFileSync(join(path, '.aurabot-source.json'), JSON.stringify({ id, version: '1.0.0' }))
  const transport = join(root, 'modules', 'transport-probe')
  mkdirSync(transport, { recursive: true })
  writeFileSync(join(transport, 'package.json'), JSON.stringify({ name: 'transport-probe', type: 'module', main: 'index.mjs',
    aurabot: { api: 2, kind: 'adapter', platforms: ['external'], settings: [{ key: 'endpoint', type: 'text' }] } }))
  writeFileSync(join(transport, 'index.mjs'), `
    export const name = 'transport-probe'
    export const kind = 'adapter'
    export async function apply(ctx) {
      await ctx.adapter({ platform: 'external', connect: async () => ({ platform: 'external', id: 'bot', selfId: 'bot',
        status: 'online', sendMessage: async () => [], sendPrivateMessage: async () => [], supports: () => false }) })
    }
  `)
  writeFileSync(join(root, 'config.json'), JSON.stringify({ enabled: true, setupDone: true,
    modules: { commands: { enabled: false }, chat: { enabled: false } },
    ext: { sandbox: { platform: 'local-test' } } }))
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  const call = async (route, data) => (await fake.call(route, data)).json()
  const save = async patch => assert.notEqual((await call('/save', patch)).ok, false)
  const cmds = () => app.modules.commands()
  assert.equal(cmds().some(c => c.name === 'status'), false)
  assert.equal(app.modules.has(id), false)
  const adapter = (await call('/panel/adapters')).adapters.find(a => a.id === 'transport-probe')
  assert.equal(adapter.fields[0].key, 'endpoint')
  await save({ modules: { [id]: { enabled: true }, 'transport-probe': { enabled: true }, commands: { enabled: true } } })
  assert.deepEqual(cmds().filter(c => c.name === 'status').map(c => c.module), ['commands'])
  await until(() => app.bots.get('bot', 'external'))
  assert.equal(app.modules.has('chat'), false)
  await save({ enabled: false, modules: { commands: { enabled: false } } })
  assert.equal(app.bots.get('bot', 'external'), undefined)
  assert.equal(cmds().some(c => c.name === 'status'), false)
  assert.ok(cmds().some(c => c.name === 'hostprobe'))
  const sandbox = await until(async () => { const s = await call('/sandbox/status'); return s.connected && s })
  const send = (text, kind = 'group') => fetch(sandbox.url + '/_sandbox/send', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, kind, userId: 'tester' }) })
  const output = async () => (await (await fetch(sandbox.url + '/_sandbox/state')).json()).messages.filter(m => m.direction === 'out')
  for (const [input, expected] of [['/hostprobe', 'pong'], ['hostmiddleware', 'middleware']]) {
    assert.ok((await send(input)).ok)
    await until(async () => (await output()).some(m => m.content.includes(expected)))
  }
  await save({ modules: { [id]: { enabled: false } } })
  assert.equal(cmds().some(c => c.name === 'hostprobe'), false)
  const before = (await output()).length
  await send('/hostprobe'); await send('hostmiddleware'); await send('/status')
  await delay(120)
  assert.equal((await output()).length, before)
  await save({ modules: { chat: { enabled: true } }, merge: { enabled: false } })
  await send('能收到我的消息吗', 'private')
  await until(async () => (await output()).some(m => m.content.includes('收到') && m.content !== '能收到我的消息吗'))
  await save({ enabled: true })
  await until(() => app.bots.get('bot', 'external'))
  assert.equal(app.modules.has(id), false)
  assert.ok((await call('/modules/community/remove', { id })).ok)
  const logs = await call('/logs?area=modules')
  assert.ok(logs.entries.some(line => line.text.includes('已卸载插件「probe」')))
  const files = await call('/logs/files')
  const tail = await call('/logs/tail?name=' + encodeURIComponent(files.files[0].name))
  assert.ok(tail.lines.some(line => line.includes('已卸载插件「probe」')))
})
