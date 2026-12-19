import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accountSettings } from '../../src/chat/proactive-settings.ts'
import { loadConfig } from '../../src/core/config/state/persist.ts'
import { startMockOneBot } from '../helpers/mock-onebot.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'
const BOT = '20000002'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function brain() {
  await sleep(1)
  return '<message>嗯</message>'
}

const call = async (path, body) => (await fake.call(path, body)).json()

let mock
let fake
let api
let dataDir

before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-panel-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  mock = await startMockOneBot({ selfId: BOT })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      modules: { 'adapter-onebot': { enabled: true } },
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      allow: { private: [OWNER], groups: [] },
      ext: {
        'adapter-onebot': {
          httpEnabled: true,
          httpUrl: mock.httpUrl,
          wsUrl: mock.wsUrl,
          httpToken: mock.token,
          wsToken: mock.token,
        },
      },
      voice: { engine: 'windows', autoChance: 0 },
      stickers: { autoChance: 0 },
      bridge: { dshTools: false, http: true, token: 'a'.repeat(32) },
    }),
  )
  fake = createFakeDsh({ brain })
  const defaultStream = fake.ctx.llm.stream.bind(fake.ctx.llm)
  fake.ctx.llm.stream = async function* (request) {
    if (!request.system?.includes('准备主动发言')) return yield* defaultStream(request)
    yield { type: 'text-delta', text: '<message>今天过得怎么样？</message>' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  fake.ctx.webServer.port = 5099
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  const until = Date.now() + 5000
  while (
    !api.bots.list().some((bot) => bot.selfId === BOT && bot.status === 'online') &&
    Date.now() < until
  )
    await sleep(25)
  assert.ok(
    api.bots.list().some((bot) => bot.selfId === BOT && bot.status === 'online'),
    JSON.stringify((await call('/panel/connections')).connections),
  )
})

after(async () => {
  await fake?.dispose()
  await mock?.close()
})

const sentToOwner = () =>
  mock.calls.filter((c) => c.action === 'send_private_msg' && String(c.params.user_id) === OWNER)

test('/state 聚合 purpose 字段（独立模块，默认关也不炸）', async () => {
  const st = await call('/state')
  assert.equal(st.ok, true)

  assert.equal(typeof st.speakUp.count, 'number')
  assert.ok(st.purpose, 'purpose 聚合字段存在')
  assert.equal(st.purpose.available, true, 'purpose 模块已提供 status()')
  assert.equal(st.purpose.enabled, true, 'P1 默认开：ext.purpose.enabled 缺省即开')
  assert.equal(st.purpose.pacing, 'default')
  assert.equal(st.purpose.dailyMax, 20, 'dailyMax 取自 speakUp.maxPerDay 默认值')
  assert.equal(st.purpose.quietStart, '23:00', '安静时段由醒着窗口 8~23 推算')
  assert.equal(st.purpose.quietEnd, '08:00')
  assert.ok(!Object.hasOwn(st, 'pet'))

  assert.ok(!JSON.stringify(st).includes('a'.repeat(32)), 'state 返回不得出现 32 位令牌明文')
})

test('面板代理 /panel/purpose/status：聚合 purpose，token 已脱敏', async () => {
  const r = await call('/panel/purpose/status')
  assert.equal(r.ok, true)
  assert.equal(r.purpose.available, true)
  assert.equal(r.purpose.enabled, true, 'P1 默认开')
  assert.ok(!Object.hasOwn(r, 'pet'))
  assert.ok(!JSON.stringify(r).includes('a'.repeat(32)))
})

const account = { platform: 'qq', botId: 'adapter-onebot', selfId: BOT, type: 'private', id: OWNER }
const save = (patch) => call('/panel/purpose/config', { target: account, ...patch })

test('调参需校验在线账号，保存的时间跟随适配器实例', async () => {
  assert.equal((await call('/panel/purpose/config', { idleMinutes: 11 })).ok, false)
  assert.equal(
    (
      await call('/panel/purpose/config', {
        target: { ...account, selfId: 'offline' },
        idleMinutes: 11,
      })
    ).ok,
    false,
  )
  const result = await save({ awakeFrom: 9, awakeTo: 22, maxPerDay: 2 })
  assert.equal(result.ok, true)
  assert.equal(result.purpose.quietStart, '22:00')
  assert.equal(result.purpose.quietEnd, '09:00')
  assert.equal(result.purpose.dailyMax, 2)
  const saved = loadConfig()
  const key = JSON.stringify([account.platform, account.botId])
  assert.equal(saved.speakUp.accounts[key].awakeFrom, 9)
  assert.equal(accountSettings(saved, { ...account, selfId: 'new-login' }).awakeFrom, 9)
  assert.equal(accountSettings(saved, { ...account, botId: 'other' }).awakeFrom, 8)
  assert.equal(saved.speakUp.awakeFrom, 8)
  assert.equal((await save({ carrier: 'pet' })).ok, false)
})

test('预览零副作用：/panel/purpose/preview 收素材拼提示词，但不发 QQ', async () => {
  const before = sentToOwner().length
  const r = await call('/panel/purpose/preview')
  assert.equal(r.ok, true)
  assert.ok(r.result, '有预览结果')
  assert.ok(r.result.stats, '预览含素材统计：' + JSON.stringify(r).slice(0, 400))
  assert.ok(Array.isArray(r.result.materials), '预览含素材列表')

  assert.ok(r.result.materials.length >= 0 && r.result.stats, '预览对象不是空 Promise 序列化')
  assert.ok(!JSON.stringify(r).includes('a'.repeat(32)), '预览返回不得出现 32 位令牌明文')
  await sleep(50)
  assert.equal(sentToOwner().length, before, '预览不得向 QQ 发送任何消息')
})

test('可以单独关闭一个适配器实例的追问', async () => {
  const result = await save({ nudge: false, enabled: false })
  assert.equal(result.ok, true)
  assert.equal(result.purpose.enabled, false)
  const saved = loadConfig()
  assert.equal(
    saved.speakUp.accounts[JSON.stringify([account.platform, account.botId])].nudge,
    false,
  )
  assert.equal(saved.speakUp.nudge, true)
})

test('手动试跑：引擎关着时明确拒绝；打开后能真跑一轮并投递私聊', async () => {
  const target = {
    platform: 'qq',
    botId: 'adapter-onebot',
    selfId: BOT,
    id: OWNER,
    type: 'private',
  }
  const missing = await call('/panel/purpose/run')
  assert.equal(missing.ok, false)
  assert.match(missing.message, /选择/)
  const r0 = await call('/panel/purpose/run', { target })
  assert.equal(r0.ok, false, '默认关：run 明确报「开关是关的」')
  assert.match(String(r0.message || ''), /开关/)

  const on = await save({ enabled: true, awakeFrom: 0, awakeTo: 24 })
  assert.equal(on.ok, true)
  const before = sentToOwner().length
  const r = await call('/panel/purpose/run', { target })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(sentToOwner().length, before + 1, JSON.stringify(r))

  await save({ enabled: false, awakeFrom: 8, awakeTo: 23 })
})
