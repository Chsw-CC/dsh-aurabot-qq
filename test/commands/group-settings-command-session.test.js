import { installOwnerCommands } from '../helpers/community-commands.js'
import { test } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
const OWNER = 'boss', G = '30000003', H = '40000004'
test('指令走管线、绕过模型：单群、批量确认、面板同步、关闭后拒绝且不落入 LLM', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-group-command-'))
  process.env.AURABOT_DATA_DIR = root; process.env.AURABOT_WORKSPACE = join(root, 'workspace')
  installOwnerCommands(root)
  writeFileSync(join(root, 'config.json'), JSON.stringify({ enabled: true, setupDone: true,
    owners: [{ platform: 'alpha', userId: OWNER }], allow: { private: ['guest'], groups: [G] }, voice: { enabled: false },
    merge: { enabled: false }, modules: { commands: { enabled: true }, sandbox: { enabled: false } } }))
  const fake = createFakeDsh({ brain: async () => { throw new Error('命令不能进入 LLM') } })
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  t.after(async () => { fake.dispose(); await app.dispose?.(); cleanupDir(root) })
  await app.ready
  const command = async (text, userId = OWNER, group = false) => {
    const r = (await fake.call('/debug/adapter', { platform: 'alpha', type: group ? 'group' : 'private', userId, channelId: group ? G : userId, text },
      { 'content-type': 'application/json' })).json()
    return r.sent.map(s => typeof s.content === 'string' ? s.content : JSON.stringify(s.content)).join('\n')
  }
  const groups = [G, H]
  assert.match(await command(`/群设置 修改 ${G} 主动 关`), /已保存/)
  let current = (await fake.call('/state')).json().config
  assert.deepEqual(current.group.overrides[G], { proactiveEnabled: false })
  const old = structuredClone(current)
  const p = await command(`/群设置 修改 ${groups.join(',')} 窗口 开 旁听 开`)
  assert.match(p, /尚未修改/); assert.deepEqual((await fake.call('/state')).json().config, old)
  const confirm = '/群设置 确认 ' + p.match(/确认 (\d{6})/)[1]
  assert.match(await command(confirm), /已保存 2 个群/)
  current = (await fake.call('/state')).json().config
  assert.deepEqual(current.memory.passiveGroups, [G, H]); assert.deepEqual(current.allow.groups, [G])
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'config.json'))).group.overrides, current.group.overrides)
  const conflict = (await fake.call('/save', { group: old.group, _groupSettingsBase: { group: old.group } })).json()
  assert.equal(conflict.code, 'group_settings_conflict')
  assert.equal(await command(`/群设置 修改 ${G} 白名单 关`, 'guest'), '', '非主人：指令被吞掉，不回也不进模型')
  assert.equal(await command(`/群设置 修改 ${G} 白名单 关`, OWNER, true), '', '群里不认这条私聊指令')
  assert.deepEqual((await fake.call('/state')).json().config.allow.groups, [G])
  const second = { platform: 'alpha', userId: 'second' }
  const offline = (await fake.call('/save', { owners: [...current.owners, second] })).json()
  assert.equal(offline.ok, false, '离线时面板不能新增主人')
  const setOwners = owners => app.setConfig({ ...app.getConfig(), owners })
  await setOwners([...current.owners, second])
  const preview = await command('/群设置 修改 ' + groups.join(',') + ' 主动 开', second.userId)
  assert.match(preview, /尚未修改/)
  await setOwners(current.owners)
  await setOwners([...current.owners, second])
  assert.match(await command('/群设置 确认 ' + preview.match(/确认 (\d{6})/)[1], second.userId), /相关设置已变化/)
  assert.equal((await fake.call('/state')).json().config.group.overrides[G].proactiveEnabled, false)
  const save = (await fake.call('/save', { group: { ...current.group, privateCommandsEnabled: false } })).json()
  assert.notEqual(save.ok, false)
  assert.match(await command(`/群设置 修改 ${G} 白名单 关`), /指令已关闭/)
  assert.equal(fake.turns.length, 0)
  assert.deepEqual((await fake.call('/state')).json().config.allow.groups, [G])
  assert.equal(fake.logs.some(r => JSON.stringify(r).includes(confirm)), false, '审计日志不写确认码')
})
