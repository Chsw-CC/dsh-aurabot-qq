import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { tempV2Dir } from '../helpers/v2-data.js'
import { installOwnerCommands } from '../helpers/community-commands.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { apply } from '../../packages/app/index.ts'
import { saveConfig, loadConfig } from '../../src/core/config/index.ts'
import { groupSettingsTool } from '../../packages/modules/chat-tools/group-settings.ts'

const owner = 'boss',
  group = '30000003',
  platform = 'alpha',
  botId = 'alpha:debug'

test('旧版命令不处理群设置，当前工具在提交和查询完成时复核主人权限', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-group-command-'))
  process.env.AURABOT_DATA_DIR = root
  process.env.AURABOT_WORKSPACE = join(root, 'workspace')
  installOwnerCommands(root)
  saveConfig({
    enabled: true,
    owners: [{ platform, botId, userId: owner }],
    modules: { commands: { enabled: true } },
  })
  const fake = createFakeDsh({})
  const app = apply(fake.ctx)
  t.after(async () => {
    fake.dispose()
    await app.dispose?.()
  })
  await app.ready
  const catalog = (await fake.call('/commands')).json().list
  assert.ok(!catalog.some((item) => item.module === 'commands'), 'API 2 命令包不得注册命令')
  assert.ok(
    fake.logs.some(
      (line) => line.includes('commands') && line.includes('v2') && line.includes('v3'),
    ),
  )

  const guilds = Promise.withResolvers()
  const bot = { getGuildList: () => guilds.promise }
  const target = { platform, botId, type: 'private', id: owner }
  const chat = { kind: 'private', userId: owner }
  let authorized = true
  const env = {
    root: {
      get config() {
        return app.getConfig()
      },
      update(fn) {
        app.setConfig(fn(app.getConfig()))
      },
    },
    turnFromOwner: () => authorized,
    chat: { mutedUntil: () => undefined },
    logger: fake.ctx.logger,
  }
  const tool = groupSettingsTool(env, { chat, target, bot, sessionId: 's' })
  assert.ok(tool)
  for (const other of [
    { ...chat, kind: 'group' },
    { ...chat, userId: 'guest' },
  ]) {
    assert.equal(groupSettingsTool(env, { chat: other, target, bot, sessionId: 's' }), null)
  }
  const args = { action: 'set', group_id: group, proactive: false }
  const saved = await tool.execute(args)
  assert.ok(saved.ok, saved.message)
  const key = JSON.stringify([platform, 'group', group])
  assert.equal(
    (await fake.call('/state')).json().config.chatRooms[key].group.proactiveEnabled,
    false,
  )
  assert.equal(loadConfig().chatRooms[key].group.proactiveEnabled, false)
  const outstanding = tool.execute({ action: 'list' })
  authorized = false
  guilds.resolve([{ id: group, name: '测试群' }])
  const queried = await outstanding
  assert.equal(queried.ok, false)
  assert.match(queried.message, /权限已改变/)
  const denied = await tool.execute({ ...args, proactive: true })
  assert.equal(denied.ok, false)
  assert.equal(loadConfig().chatRooms[key].group.proactiveEnabled, false)
})
