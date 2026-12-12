import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { createHub, room, SCOPE } from '../helpers/hub.js'
import { normalize } from '../../src/core/config/index.ts'
import { dataDir as storePath } from '../../src/core/store/index.ts'

const OWNER = '10000001'
const BOT = '20000002'
const CHAT = room('private', OWNER)

async function setup(t) {
  const dataDir = tempV2Dir(join(tmpdir(), 'aurabot-sessmode-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  const MAP = storePath('sessions.json')
  let cfg = normalize({ enabled: true, setupDone: true, owners: [{ ...SCOPE, userId: OWNER }] })
  const fake = createFakeDsh({ brain: async () => '<message>嗯嗯</message>' })
  const hub = createHub({
    dsh: fake.ctx,
    getConfig: () => cfg,
    log: { debug() {}, info() {}, warn() {}, error() {} },
    onebot: {
      connected: true,
      async call() {
        return { message_id: 1 }
      },
    },
  })
  fake.ctx.on('session/event', hub.onSessionEvent)
  const entry = () => JSON.parse(readFileSync(MAP, 'utf8')).chats[CHAT] || {}
  let messageId = 0
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const say = async (text) => {
    await hub.onMessage({
      post_type: 'message',
      message_type: 'private',
      self_id: BOT,
      user_id: OWNER,
      message_id: ++messageId,
      sender: { user_id: OWNER, nickname: '主人' },
      message: [{ type: 'text', data: { text } }],
    })
    t.mock.timers.tick(15_000)
    for (let i = 0; i < 40; i++) await new Promise(setImmediate)
  }
  t.after(() => {
    hub.dispose()
    fake.dispose()
  })
  await say('一')
  return {
    hub,
    fake,
    entry,
    say,
    mapFile: MAP,
    debug: (value) => {
      cfg = normalize({ ...cfg, debug: value })
    },
  }
}

test('先正常建一条会话', async (t) => {
  const { entry, fake } = await setup(t)
  assert.ok(entry().sessionId, '应该有会话了')
  assert.equal(fake.agents.size, 1)
})

test('老数据（没有 mode / sessions）继续用原会话，不新建', async (t) => {
  const { entry, fake, say, mapFile } = await setup(t)
  const A = entry().sessionId

  const m = JSON.parse(readFileSync(mapFile, 'utf8'))
  delete m.chats[CHAT].mode
  delete m.chats[CHAT].sessions
  writeFileSync(mapFile, JSON.stringify(m))

  const before = fake.agents.size
  await say('二')
  assert.equal(entry().sessionId, A, '应该还是原来那条会话')
  assert.equal(fake.agents.size, before, '不该新建')
})

test('切到调试再切回来，各自接回原来的会话', async (t) => {
  const { entry, hub, fake, say, debug } = await setup(t)
  const A = entry().sessionId
  debug(true)
  await hub.ensureDebugSession()
  const B = entry().sessions.debug
  assert.ok(B, '调试会话应该记下来')
  assert.notEqual(String(B), String(A), '调试和正式是两条会话')
  assert.equal(String(entry().sessions.live), String(A), '正式那条没被顶掉')

  const before = fake.agents.size
  debug(false)
  await say('三')
  assert.equal(String(entry().sessions.live), String(A), '切回正式接回原来那条')
  assert.equal(fake.agents.size, before, '切模式不该新建会话')

  assert.equal(String(entry().sessionId), String(A), '当前会话要指回正式那条')
  assert.equal(entry().mode, 'live', '映射里的模式要跟着变')
  assert.equal(hub.lastTextOf(A), '三', '切回正式后这条消息要进原来那条会话')
})

test('在侧栏会话里直接打字，也会更新 lastText（面板上下文靠它触发）', async (t) => {
  const { entry, hub } = await setup(t)
  const sid = entry().sessions.live
  hub.onSessionEvent(
    { id: sid },
    {
      type: 'user/message',
      data: { message: { content: [{ type: 'text', text: '群里今天聊什么了' }] } },
    },
  )
  assert.equal(hub.lastTextOf(sid), '群里今天聊什么了', '直接打的那句要能被上下文看到')
})
