import { dataDir as dataPath } from '../../src/core/store/index.ts'
import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockOneBot } from '../helpers/mock-onebot.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'
const BOT = '20000002'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 25000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await sleep(50)
  }
  throw new Error('等不到条件成立')
}

let mock
let fake
let api
let dataDir
before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-claim-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  mkdirSync(join(dataDir, 'personas'), { recursive: true })
  mkdirSync(join(dataDir, 'chatlog'), { recursive: true })

  mkdirSync(join(dataDir, 'personas', 'xiaoxing'), { recursive: true })
  writeFileSync(
    join(dataDir, 'personas', 'xiaoxing', 'xiaoxing.md'),
    '---\nname: 小星\ntags: []\n---\n\n你是小星。\n',
  )
  writeFileSync(
    join(dataDir, 'memories.json'),
    JSON.stringify({
      items: [
        {
          id: 'old1',
          text: '主人喜欢吃辣',
          about: '',
          aboutName: '',
          importance: 0.6,
          source: 'panel',
          at: Date.now(),
        },
      ],
    }),
  )
  writeFileSync(join(dataDir, 'sessions.json'), JSON.stringify({ chats: {} }))
  writeFileSync(
    join(dataDir, 'chatlog', '2026-01-01.jsonl'),
    JSON.stringify({
      t: 1,
      chatId: `private:${OWNER}#qq/adapter-onebot`,
      who: '主人',
      text: '老聊天',
    }),
  )
  mock = await startMockOneBot({ selfId: BOT })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      inboundAccess: {
        privateUsers: [OWNER].map((id) => ({ platform: 'qq', botId: 'adapter-onebot', id })),
      },
      persona: { current: 'xiaoxing' },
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
      voice: { engine: 'windows', autoChance: 0 },
      stickers: { autoChance: 0 },
      merge: { waitSec: 0.2, maxSec: 1 },
    }),
  )
  fake = createFakeDsh({ brain: async () => '<message>嗯</message>' })
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })
  await until(() => mock.connected() > 0)
})

after(async () => {
  fake?.dispose()
  await mock?.close()
  setTimeout(() => process.exit(0), 200).unref()
})

const priv = (t) => ({
  message_type: 'private',
  sub_type: 'friend',
  user_id: Number(OWNER),
  message_id: Math.floor(Math.random() * 1e6),
  sender: { user_id: Number(OWNER), nickname: 'xiaoming' },
  message: [{ type: 'text', data: { text: t } }],
})
const replies = () => mock.calls.filter((c) => c.action === 'send_private_msg').length

async function say(t) {
  const before = replies()
  mock.push(priv(t))
  await until(() => replies() > before && !api.hub.busy())
}
const sessionsOf = (dir) =>
  JSON.parse(
    readFileSync(
      dir === dataDir ? dataPath('sessions.json') : xiaoxingDir('sessions.json'),
      'utf8',
    ),
  ).chats
const memories = async () => (await fake.call('/memories')).json().items
const xiaoxingDir = (...parts) => dataPath('persona-data', 'xiaoxing', ...parts)

test('没认领时不自动认领，面板能看到待认领', async () => {
  assert.equal(api.getConfig().persona.dataOwner || '', '')
  const r = (await fake.call('/personas')).json()
  assert.equal(r.dataOwner, '')
  assert.equal(r.claimPending, true)
})

let pendingSession
test('待认领期间和老版本一样：当前人格也用根目录', async () => {
  await say('还是老样子吗')
  const entry = sessionsOf(dataDir)[`private:${OWNER}#qq/adapter-onebot`]
  assert.ok(entry?.sessionId)
  assert.equal(entry.title, 'qq · 主人私聊', '使用平台名')
  pendingSession = entry.sessionId
  assert.ok((await memories()).some((m) => m.text === '主人喜欢吃辣'))
  assert.equal(existsSync(xiaoxingDir()), false)
})

test('认领前切换人格也要检查参数；认领不存在的人格被拒绝', async () => {
  assert.equal((await fake.call('/persona/data-owner', { id: 'nobody' })).json().ok, false)
})

test('认领给大肥鱼后：小星换用自己的目录，根目录数据归大肥鱼', async () => {
  const r = (await fake.call('/persona/data-owner', { id: 'dafeiyu' })).json()
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(api.getConfig().persona.dataOwner, 'dafeiyu')
  assert.equal(api.getConfig().persona.current, 'xiaoxing', '认领不改当前人格')
  assert.equal((await fake.call('/personas')).json().claimPending, false)
  assert.ok(
    (await memories()).some((m) => m.text === '主人喜欢吃辣'),
    '记忆按机器人隔离，认领/切人格不清空当前机器人的记忆',
  )
  await say('小星来了')
  assert.notEqual(
    sessionsOf(xiaoxingDir())[`private:${OWNER}#qq/adapter-onebot`].sessionId,
    pendingSession,
  )
  assert.equal(
    sessionsOf(dataDir)[`private:${OWNER}#qq/adapter-onebot`].sessionId,
    pendingSession,
    '根目录会话留给大肥鱼',
  )
  assert.equal(
    (await fake.call('/persona/data-owner', { id: 'xiaoxing' })).json().ok,
    false,
    '认领只能做一次',
  )
})

test('切换人格不会冲掉认领结果', async () => {
  assert.equal((await fake.call('/persona/use', { id: 'dafeiyu' })).json().ok, true)
  assert.equal(api.getConfig().persona.dataOwner, 'dafeiyu')
  assert.ok((await memories()).some((m) => m.text === '主人喜欢吃辣'))
})

test('删除人格：正在用的人格换个写法也删不掉；可以连数据一起删，根目录不受影响', async () => {
  assert.equal((await fake.call('/persona/delete', { id: 'dafeiyu!' })).json().ok, false)
  assert.ok(existsSync(dataPath('personas', 'dafeiyu', 'dafeiyu.md')))
  const r = (await fake.call('/persona/delete', { id: 'xiaoxing', withData: true })).json()
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(existsSync(xiaoxingDir()), false)
  assert.ok(existsSync(dataPath('sessions.json')))
  assert.ok(existsSync(dataPath('database.sqlite')))
})
