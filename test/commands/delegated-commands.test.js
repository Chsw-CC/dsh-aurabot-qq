import { installOwnerCommands } from '../helpers/community-commands.js'
import { test } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { modelPreferences } from '../../packages/modules/llm/selection.ts'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { canDelegate, commandKey } from '../../src/chat/policy/rules/delegation.ts'
import { normalize } from '../../src/core/config/index.ts'

const owner = '10000001'
const guest = '10000002'
const guest2 = '10000003'

test('授权按私聊、命令和用户分别检查，扩展命令按模块身份成键', () => {
  const cfg = normalize({ owners: [{ platform: 'alpha', userId: owner }], allow: { private: [guest] }, commandAllow: { reset: [guest], 'ext:other:画图': [guest] } })
  const dm = { type: 'private', userId: guest, authority: 2 }
  assert.equal(canDelegate(cfg, dm, 'reset'), true)
  assert.equal(canDelegate(cfg, dm, 'model'), false)
  assert.equal(canDelegate(cfg, { ...dm, authority: 1 }, 'reset'), false)
  assert.equal(commandKey({ name: 'hello', module: 'market-author/hello' }), 'ext:market-author/hello:hello')
  assert.equal(canDelegate(cfg, { ...dm, type: 'group' }, 'reset'), false)
  assert.equal(canDelegate(cfg, { ...dm, userId: guest2 }, 'reset'), false)
  assert.equal(commandKey({ name: 'reset', module: 'commands' }), 'reset')
  assert.equal(commandKey({ name: 'off', module: 'commands' }), '')
  assert.equal(commandKey({ name: '画图', module: 'other' }), 'ext:other:画图')
  assert.equal(commandKey({ name: '画图', module: '../other' }), '')
  assert.equal(canDelegate(cfg, dm, commandKey({ name: '画图', module: 'other' })), true)
  assert.equal(canDelegate(cfg, dm, commandKey({ name: '画图', module: 'another' })), false)
})

test('消息入口执行已授权重开，拒绝未授权的全局开关和群内命令（任意平台）', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-delegated-'))
  process.env.AURABOT_DATA_DIR = dir
  installOwnerCommands(dir)
  const room = `private:${guest}#alpha/alpha:debug`
  const config = { enabled: true, owners: [{ platform: 'alpha', userId: owner }],
    allow: { private: [guest], groups: ['30000003'] }, commandAllow: { reset: [guest], help: [guest], model: [guest], 'ext:probe:hello': [guest] },
    merge: { enabled: false }, modules: { commands: { enabled: true }, probe: { enabled: true }, sandbox: { enabled: false } } }
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config))
  mkdirSync(join(dir, 'modules', 'probe'), { recursive: true })
  writeFileSync(join(dir, 'modules', 'probe', 'index.mjs'), `export const name = 'probe'
export function apply(ctx) {
  ctx.private().command('hello').authority(3).action(() => { globalThis.__delegatedProbe = (globalThis.__delegatedProbe || 0) + 1 })
}`)
  writeFileSync(join(dir, 'sessions.json'), JSON.stringify({ chats: { [room]: { sessionId: 'old-session' } } }))
  const fake = createFakeDsh({ brain: async () => '' })
  const { apply } = await import('../../packages/app/index.ts')
  const api = apply(fake.ctx)
  await api.ready
  t.after(() => { delete globalThis.__delegatedProbe; fake.dispose(); cleanupDir(dir) })
  const say = async (text, { userId = guest, group = false } = {}) => (await fake.call('/debug/adapter',
    { platform: 'alpha', type: group ? 'group' : 'private', userId, channelId: group ? '30000003' : userId, text }, { 'content-type': 'application/json' })).json()
  const state = async () => (await fake.call('/state')).json().config
  const grant = await fake.call('/panel/identities/edit', { action: 'save', platform: 'alpha', botId: 'alpha:debug', id: guest, kind: 'user', level: 2, alias: '' }, { 'content-type': 'application/json' })
  assert.equal(grant.json().ok, true)
  await say('/权限 添加 命令 off ' + guest)
  await say('/权限 添加 命令 off ' + guest, { userId: owner, group: true })
  assert.equal((await state()).commandAllow.off, undefined)
  const panel = await fake.call('/permissions/subject', { id: guest, changes: { mood: true } }, { 'content-type': 'application/json' })
  assert.equal(panel.json().ok, true)
  const denied = await fake.call('/permissions/subject', { id: guest, changes: { status: true, off: true } }, { 'content-type': 'application/json' })
  assert.equal(denied.json().ok, false)
  assert.equal((await state()).commandAllow.status.includes(guest), false)
  await say('/权限 添加 命令 status ' + guest, { userId: owner })
  assert.equal((await state()).commandAllow.status.includes(guest), true)
  await say('/权限 移除 命令 status ' + guest, { userId: owner })
  assert.equal((await state()).commandAllow.status.includes(guest), false)
  assert.equal((await state()).commandAllow.mood.includes(guest), true)
  const help = JSON.stringify((await say('/help')).sent)
  assert.match(help, /\/reset/); assert.match(help, /\/mood/); assert.doesNotMatch(help, /\/off|\/status/)
  await say('/reset')
  assert.equal(JSON.parse(readFileSync(join(dir, 'sessions.json'), 'utf8')).chats[room], undefined)
  assert.deepEqual(fake.ctx.workspaceRegistry.archivedSessionIds, ['old-session'])
  await say('/off')
  assert.equal((await state()).enabled, true)
  await say('/hello')
  assert.equal(globalThis.__delegatedProbe, 1)
  await say('/hello', { group: true })
  assert.equal(globalThis.__delegatedProbe, 1)
})

test('模型选择按登录身份与房间保存，重启后可单独清除', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-models-'))
  t.after(() => cleanupDir(dir))
  const file = join(dir, 'models.json')
  const first = { platform: 'telegram', botId: 'a', type: 'private', id: '42' }
  const other = { ...first, botId: 'b' }
  const choice = { provider: 'vendor', model: 'scheduled' }
  const load = () => modelPreferences(file, async () => [])
  load().set(first, 'login', choice)
  const models = load()
  assert.deepEqual(models.get(first, 'login'), choice)
  for (const target of [other, { ...first, platform: 'qq' }, { ...first, type: 'group' }]) {
    assert.equal(models.get(target, 'login'), null)
  }
  assert.equal(models.get(first, 'replacement'), null)
  models.set(other, 'login', choice)
  models.set(first, 'login', null)
  assert.equal(load().get(first, 'login'), null)
  assert.deepEqual(load().get(other, 'login'), choice)
})

test('市场版主人命令沿用原有授权键和敏感指令限制', async () => {
  const { commandKey } = await import('../../src/chat/policy/rules/delegation.ts')
  assert.equal(commandKey({ module: 'shangxueink/commands', name: 'status' }), 'status')
  assert.equal(commandKey({ module: 'shangxueink/commands', name: 'permissions' }), '')
})
