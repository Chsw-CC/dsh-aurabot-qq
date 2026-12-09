import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockOneBot } from '../helpers/mock-onebot.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'
const BOT = '20000002'
const LOGIN_DELAY = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 24000) => {
  const t = Date.now()
  while (Date.now() - t < ms) {
    if (await fn()) return true
    await sleep(20)
  }
  return false
}

let mock
let fake
let dataDir

const seen = {}

const priv = (text) => ({
  post_type: 'message',
  message_type: 'private',
  sub_type: 'friend',
  self_id: Number(BOT),
  user_id: Number(OWNER),
  time: Math.floor(Date.now() / 1000),
  message_id: Math.floor(Math.random() * 1e6),
  message: [{ type: 'text', data: { text } }],
  sender: { user_id: Number(OWNER), nickname: '主人' },
})
const sends = () =>
  mock.calls.filter(
    (c) => c.action === 'send_private_msg' && String(c.params.user_id) === String(OWNER),
  )

before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-login-buffer-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mock = await startMockOneBot({ selfId: BOT, loginDelayMs: LOGIN_DELAY })
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      allow: { private: [OWNER], groups: [] },

      modules: { 'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] } },
      ext: {
        'adapter-onebot': {
          selfId: BOT,
          httpEnabled: true,
          httpUrl: mock.httpUrl,
          wsUrl: mock.wsUrl,
          httpToken: mock.token,
          wsToken: mock.token,
        },
      },
      voice: { enabled: false },
      stickers: { autoChance: 0, collect: false },
      merge: { enabled: false },
    }),
  )
  fake = createFakeDsh({ brain: async () => '<message>收到啦</message>' })
  const host = await import('../../packages/app/index.ts')
  host.apply(fake.ctx)

  const reconnect = fake.call('/bots/reconnect', { instance: 'adapter-onebot' }).catch(() => null)
  const started = await until(() => mock.calls.some((c) => c.action === 'get_login_info'))
  assert.ok(started, '连接后应该发起登录核对')
  seen.loginCall = mock.calls.filter((c) => c.action === 'get_login_info').at(-1)

  mock.push(priv('刚连上的这句话别丢'))

  await reconnect
  const replied = await until(() => sends().length > 0)
  seen.replied = replied
  seen.sent = sends().at(-1)
})

after(async () => {
  fake?.dispose()
  await mock?.close()
})

test('核对期间收到的消息，核对通过后补处理（不丢）', () => {
  assert.ok(seen.replied, '核对期间那条消息应该被补处理，并收到回复')
  assert.match(String(seen.sent.params.message?.[0]?.data?.text || ''), /收到/)

  const gap = seen.sent.t - seen.loginCall.t
  assert.ok(gap >= LOGIN_DELAY - 200, `回复应晚于核对完成（实际 ${gap}ms）`)
})
