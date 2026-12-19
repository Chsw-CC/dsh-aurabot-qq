import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { tempV2Dir } from '../helpers/v2-data.js'
import { startMockOneBot } from '../helpers/mock-onebot.js'

const selfId = '20000002'
let mock
const renamed = []
let fake
let api
let dataDir

before(async () => {
  mock = await startMockOneBot({ selfId })
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-p5-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', userId: '10000001' }],
      allow: { private: ['10000001'], groups: [] },
      ext: {
        'adapter-onebot': {
          httpEnabled: true,
          selfId,
          httpUrl: mock.httpUrl,
          wsUrl: mock.wsUrl,
          httpToken: mock.token,
          wsToken: mock.token,
        },
      },
      modules: { 'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] } },
      voice: { autoChance: 0 },
      stickers: { autoChance: 0 },
    }),
  )
  fake = createFakeDsh({ brain: async () => '嗯' })
  const ctl = fake.ctx.services.sessionController
  const origRename = ctl.rename.bind(ctl)
  ctl.rename = async (arg) => {
    renamed.push(arg.title)
    return origRename(arg)
  }
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })
  const online = () => api.bots.list().some((bot) => bot.selfId === selfId && bot.status === 'online')
  for (let i = 0; i < 100 && !online(); i++)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(online(), '后台会话需要在线的非沙盒机器人')
})

after(async () => {
  await fake?.dispose()
  await mock?.close()
})

test('系统会话标题：模块自带「QQ · 」前缀时不再拼第二次', async () => {
  await api.hub.runSystemTurn('p5-title', 'QQ · 主动搭话（测试）', '嗯', { timeoutMs: 8000 })
  const prefix = renamed.find((t) => t.endsWith(' · 主动搭话（测试）'))?.split(' · 主动搭话')[0]
  assert.ok(prefix, JSON.stringify(renamed))
  assert.ok(
    !renamed.some((t) => typeof t === 'string' && t.startsWith('QQ · QQ · ')),
    '不能出现双前缀',
  )

  await api.hub.runSystemTurn('p5-title2', '每日自审', '嗯', { timeoutMs: 8000 })
  assert.ok(renamed.includes(prefix + ' · 每日自审'))
})

test('被归档的会话：宿主有 unarchiveSession 就解归档接着用，不开新房', async () => {
  await api.hub.runSystemTurn('p5-arc', '归档测试', '一', { timeoutMs: 8000 })
  const first = fake.turns.at(-1).sessionId
  const reg = fake.ctx.workspaceRegistry
  reg.archivedSessionIds.push(first)
  const restored = []
  reg.unarchiveSession = async (id) => {
    restored.push(id)
    const i = reg.archivedSessionIds.indexOf(id)
    if (i >= 0) reg.archivedSessionIds.splice(i, 1)
  }
  await api.hub.runSystemTurn('p5-arc', '归档测试', '二', { timeoutMs: 8000 })
  const second = fake.turns.at(-1).sessionId
  assert.equal(second, first, '还是同一间房')
  assert.deepEqual(restored, [first], '真的调了解归档')
})

test('宿主没有 unarchiveSession：还是换一个新的（不硬撑）', async () => {
  delete fake.ctx.workspaceRegistry.unarchiveSession
  await api.hub.runSystemTurn('p5-arc2', '归档测试二', '一', { timeoutMs: 8000 })
  const first = fake.turns.at(-1).sessionId
  fake.ctx.workspaceRegistry.archivedSessionIds.push(first)
  await api.hub.runSystemTurn('p5-arc2', '归档测试二', '二', { timeoutMs: 8000 })
  const second = fake.turns.at(-1).sessionId
  assert.notEqual(second, first)
})

test('人格规则：改说「一条消息里可以有两三句」，不再要求一句一行', () => {
  const rules = fake.variables.get('aurabot_rules_private')()
  assert.match(rules, /每条要发的话都放在一对 <message>/)
  assert.doesNotMatch(rules, /一句一行，每一行会单独发成一条消息/)
})
