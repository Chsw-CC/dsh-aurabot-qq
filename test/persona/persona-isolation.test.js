import { dataDir as dataPath } from '../../src/core/store/index.ts'
import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockOneBot } from '../helpers/mock-onebot.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { rowsOf, rowsOfRoot } from '../helpers/chatlog.mjs'

const OWNER = '10000001'
const FRIEND = '10000003'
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

let slow = null
async function brain({ text }) {
  if (text.includes('慢慢回') && slow) await slow.promise
  return '<message>嗯</message>'
}

let mock
let fake
let api
let dataDir
before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-persona-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  mock = await startMockOneBot({ selfId: BOT })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      inboundAccess: {
        privateUsers: [OWNER, FRIEND].map((id) => ({
          platform: 'qq',
          botId: 'adapter-onebot',
          id,
        })),
      },
      modules: {
        'look-probe': { enabled: true },
        'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] },
      },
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
  const probeDir = join(dataDir, 'modules', 'look-probe')
  mkdirSync(probeDir, { recursive: true })
  writeFileSync(
    join(probeDir, 'package.json'),
    JSON.stringify({ name: 'look-probe', main: 'index.mjs', aurabot: { api: 3 } }),
  )
  writeFileSync(
    join(probeDir, 'index.mjs'),
    "export const name = 'look-probe'; export function apply(ctx) { return ctx.chat.persona }",
  )
  fake = createFakeDsh({ brain })
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })
  await until(() => mock.connected() > 0)
  await fake.call('/persona/save', { id: 'xiaoxing', name: '小星', tags: [], body: '你是小星。' })
})

after(async () => {
  fake?.dispose()
  await mock?.close()
  setTimeout(() => process.exit(0), 200).unref()
})

const priv = (user_id, t) => ({
  message_type: 'private',
  sub_type: 'friend',
  user_id: Number(user_id),
  message_id: Math.floor(Math.random() * 1e6),
  sender: { user_id: Number(user_id), nickname: user_id === OWNER ? 'xiaoming' : '朋友' },
  message: [{ type: 'text', data: { text: t } }],
})
const repliesTo = (qq) =>
  mock.calls.filter(
    (c) => c.action === 'send_private_msg' && String(c.params.user_id) === String(qq),
  ).length
const xiaoxingDir = (...parts) => dataPath('persona-data', 'xiaoxing', ...parts)
const sessionsOf = (dir) =>
  JSON.parse(
    readFileSync(
      dir === dataDir ? dataPath('sessions.json') : xiaoxingDir('sessions.json'),
      'utf8',
    ),
  ).chats
const use = async (id) => {
  const r = await fake.call('/persona/use', { id })
  assert.equal(r.json().ok, true, r.raw())
}

async function say(qq, t) {
  const before = repliesTo(qq)
  mock.push(priv(qq, t))
  await until(() => repliesTo(qq) > before && !api.hub.busy())
}
const memories = async () => (await fake.call('/memories')).json().items

test('全新安装：启动时把当前人格认领为根目录人格', () => {
  assert.equal(api.getConfig().persona.dataOwner, 'dafeiyu')
})

let rootSession
test('根目录人格的会话和流水仍在老路径，标题使用平台前缀', async () => {
  await say(OWNER, '你好呀')
  const entry = sessionsOf(dataDir)[`private:${OWNER}#qq/adapter-onebot`]
  assert.ok(entry?.sessionId)
  assert.equal(entry.title, 'qq · 主人私聊')
  rootSession = entry.sessionId
  assert.ok(rowsOf(dataDir).some((r) => r.text === '你好呀'))
  assert.equal(existsSync(xiaoxingDir('sessions.json')), false)
})

let xiaoxingSession
test('切到小星：新开会话，会话表和流水在 persona-data/xiaoxing，标题带人格名', async () => {
  await use('xiaoxing')
  await say(OWNER, '小星在吗')
  const entry = sessionsOf(xiaoxingDir())[`private:${OWNER}#qq/adapter-onebot`]
  assert.ok(entry?.sessionId)
  assert.notEqual(entry.sessionId, rootSession)
  assert.match(entry.title, /小星/)
  xiaoxingSession = entry.sessionId
  assert.ok(rowsOf(xiaoxingDir()).some((r) => r.text === '小星在吗'))
  assert.ok(!rowsOfRoot(dataDir).some((r) => r.text === '小星在吗'), '小星的聊天不能写进根目录流水')
  assert.ok(
    rowsOf(xiaoxingDir()).some((r) => r.who === 'bot'),
    '小星的回复记在小星的流水里',
  )
})

test('记忆按机器人（platform + botId）隔离：不同机器人互不可见，同机器人切人格仍保留', async () => {
  const add = await fake.call('/memory/add?platform=qq&botId=adapter-onebot', {
    text: '主人最近在学做草莓蛋糕',
  })
  assert.equal(add.json().ok, true, add.raw())
  const listOf = async (botId) =>
    (await fake.call(`/memories?platform=qq&botId=${botId}`)).json().items
  assert.ok((await listOf('adapter-onebot')).some((m) => m.text.includes('草莓蛋糕')))
  assert.ok(
    !(await listOf('bot-other')).some((m) => m.text.includes('草莓蛋糕')),
    '其他机器人看不到该记忆',
  )
  await use('dafeiyu')
  assert.ok(
    (await listOf('adapter-onebot')).some((m) => m.text.includes('草莓蛋糕')),
    '同一机器人切换人格后记忆仍在',
  )
  await use('xiaoxing')
  assert.ok((await listOf('adapter-onebot')).some((m) => m.text.includes('草莓蛋糕')))
})

test('切回大肥鱼继续原来的会话', async () => {
  await use('dafeiyu')
  await say(OWNER, '回来啦')
  assert.equal(sessionsOf(dataDir)[`private:${OWNER}#qq/adapter-onebot`].sessionId, rootSession)
  assert.equal(
    sessionsOf(xiaoxingDir())[`private:${OWNER}#qq/adapter-onebot`].sessionId,
    xiaoxingSession,
  )
})

test('她正在回复时拒绝切换人格', async () => {
  let release
  slow = {
    promise: new Promise((r) => {
      release = r
    }),
  }
  const before = repliesTo(OWNER)
  mock.push(priv(OWNER, '慢慢回'))
  await until(() => fake.turns.length && api.hub.busy())
  const r = await fake.call('/persona/use', { id: 'xiaoxing' })
  assert.equal(r.json().ok, false)
  assert.equal(api.getConfig().persona.current, 'dafeiyu')
  release()
  slow = null
  await until(() => repliesTo(OWNER) > before && !api.hub.busy())
})

test('会话事件在调用方异步链之外到达时，回复记到会话所属人格', async () => {
  await use('xiaoxing')
  await new Promise((resolve) =>
    setImmediate(() => {
      const session = { id: rootSession }
      fake.emit('session/event', session, {
        type: 'user/message',
        data: {
          source: { kind: 'user' },
          message: { content: [{ type: 'text', text: '窗口里打的字' }] },
        },
      })
      fake.emit('session/event', session, {
        type: 'assistant/message',
        data: {
          turn: 900,
          message: { content: [{ type: 'text', text: '<message>窗口回复测试</message>' }] },
        },
      })
      fake.emit('session/event', session, {
        type: 'turn/end',
        data: { turn: 900, reason: { kind: 'completed' } },
      })
      resolve()
    }),
  )
  await until(() =>
    rowsOfRoot(dataDir).some((r) => r.who === 'bot' && r.text.includes('窗口回复测试')),
  )
  assert.ok(!rowsOf(xiaoxingDir()).some((r) => r.text.includes('窗口回复测试')))
  assert.equal(api.hub.personaOf(rootSession), 'dafeiyu')
  assert.equal(api.hub.personaOf(xiaoxingSession), 'xiaoxing')
})

test('人设图与外貌按会话人格读取，提示词遵循异步上下文人格', async () => {
  const { personaScope } = await import('../../src/persona/personas.ts')
  const { deleteLook, saveAppearance, saveLookImage } = await import(
    '../../src/persona/persona-look.ts'
  )
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64)])
  const other = Buffer.concat([png, Buffer.from([1])])
  deleteLook('dafeiyu')
  saveAppearance('dafeiyu', '蓝色短发')
  saveAppearance('xiaoxing', '银色长发')
  saveLookImage('dafeiyu', png)
  saveLookImage('xiaoxing', other)
  const personas = api.modules.use('look-probe')
  assert.ok(personas, JSON.stringify(api.modules.status().find((row) => row.id === 'look-probe')))
  await use('xiaoxing')
  assert.equal(personas.look(rootSession).appearance, '蓝色短发')
  assert.deepEqual(personas.look(rootSession).image, png)
  assert.equal(personas.look(xiaoxingSession).appearance, '银色长发')
  assert.deepEqual(personas.look(xiaoxingSession).image, other)
  assert.equal(personas.look().appearance, '银色长发')
  personaScope.run('dafeiyu', () => {
    assert.equal(personas.look().appearance, '蓝色短发')
    assert.match(fake.variables.get('aurabot_persona')(), /蓝色短发/)
    assert.doesNotMatch(fake.variables.get('aurabot_persona')(), /银色长发/)
  })
})

test('不再记住某人：对所有人格生效', async () => {
  await use('xiaoxing')
  assert.equal(
    (await fake.call('/profiles/save', { qq: FRIEND, text: '一起打游戏的朋友' })).json().ok,
    true,
  )
  await use('dafeiyu')
  assert.equal(
    (await fake.call('/persona/person/no-memory', { qq: FRIEND, enabled: true })).json().ok,
    true,
  )
  await use('xiaoxing')
  assert.equal(
    (await fake.call('/profiles/save', { qq: FRIEND, text: '又写一次' })).json().ok,
    false,
    '小星也不能再记这个人',
  )
})

test('QQ 里说「忘掉…」：所有人格一起忘', async () => {
  await use('xiaoxing')
  await say(OWNER, '记住我养了一只叫团子的猫')
  await use('dafeiyu')
  await say(OWNER, '记住我养了一只叫团子的猫')
  await say(OWNER, '忘掉叫团子的猫')
  const live = (items) => items.filter((m) => m.text.includes('团子') && !m.invalidAt)
  assert.equal(live(await memories()).length, 0)
  await use('xiaoxing')
  assert.equal(live(await memories()).length, 0, '小星也忘了')
})

test('面板「清理某人的记忆」只清当前人格：截止时间记在这个人格的会话表里', async () => {
  await use('xiaoxing')
  const r = await fake.call(
    '/persona/person/reset',
    { qq: FRIEND },
    { 'content-type': 'application/json' },
  )
  assert.equal(r.json().ok, true, r.raw())
  assert.ok(
    JSON.parse(readFileSync(xiaoxingDir('sessions.json'), 'utf8')).memoryCutoffs?.[FRIEND] > 0,
  )
  assert.equal(
    JSON.parse(readFileSync(dataPath('sessions.json'), 'utf8')).memoryCutoffs?.[FRIEND],
    undefined,
    '大肥鱼的不动',
  )
  assert.ok(api.hub.memoryResetAt(FRIEND) > 0)
  await use('dafeiyu')
  assert.equal(api.hub.memoryResetAt(FRIEND), 0)
})

test('后台任务跨过人格切换：剩下的后台轮次作废，不用旧人格的会话做事', async () => {
  const { personaScope } = await import('../../src/persona/personas.ts')
  await use('xiaoxing')
  await assert.rejects(
    personaScope.run('dafeiyu', () => api.hub.runSystemTurn('probe', '探针', '随便说点什么')),
    /人格已切换/,
  )
})

test('重新开始所有 QQ 会话：所有人格的会话表都清空', async () => {
  await use('xiaoxing')
  const missing = await fake.call('/sessions/reset', {})
  assert.equal(missing.json().ok, false)
  const r = await fake.call('/sessions/reset', { platform: 'qq', botId: 'adapter-onebot' })
  assert.equal(r.json().ok, true, r.raw())
  assert.deepEqual(sessionsOf(xiaoxingDir()), {})
  assert.deepEqual(
    sessionsOf(dataDir),
    {},
    '不是当前人格的会话表也要清空，否则切回去会解归档旧会话',
  )
})
