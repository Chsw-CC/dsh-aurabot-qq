import { startMockOneBot } from '../helpers/mock-onebot.js'
import { dataDir as dataPath } from '../../src/core/store/index.ts'
import { createHash } from 'node:crypto'
import { targetKey } from '../../src/core/pipeline/target.ts'
import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { createBook } from '../../packages/modules/autotelic/impl/plan/book.ts'
import { createJournal } from '../../packages/modules/autotelic/impl/observe/reflect.ts'
import { cleanupDir } from '../helpers/cleanup.js'

const OWNER = '10000001'
const selfId = '20000002'
const target = { platform: 'qq', botId: 'adapter-onebot', type: 'private', id: OWNER }
const roomDir = createHash('sha256')
  .update(JSON.stringify([selfId, targetKey(target)]))
  .digest('hex')
let gateway
let fake
let api
let dataDir
before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-persona-state-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  gateway = await startMockOneBot({ selfId })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      inboundAccess: {
        privateUsers: [OWNER].map((id) => ({ platform: 'qq', botId: 'adapter-onebot', id })),
      },
      modules: { 'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] } },
      ext: {
        purpose: { enabled: true },
        'adapter-onebot': { selfId, wsUrl: gateway.wsUrl, wsToken: gateway.token },
      },
    }),
  )
  fake = createFakeDsh({ brain: async () => '<message>嗯</message>' })
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  const reconnect = (await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })).json()
  assert.ok(reconnect.ok, reconnect.message)
  await fake.call('/persona/save', {
    id: 'shoko',
    name: '翔子',
    tags: [],
    body: '你是牧之原翔子。',
  })
})

after(async () => {
  fake?.dispose()
  await gateway?.close()
  setTimeout(() => process.exit(0), 200).unref()
})

const use = async (id) => {
  const r = await fake.call('/persona/use', { id })
  assert.equal(r.json().ok, true, r.raw())
}
const shokoDir = (...parts) => dataPath('persona-data', 'shoko', ...parts)

const turn = async () => {
  return api.modules.contextFor({
    target,
    chat: { kind: 'private', userId: OWNER, chatId: `private:${OWNER}#qq/adapter-onebot` },
    sessionId: 's',
  })
}
const drives = (dir, need) => {
  dir = join(dir === dataDir ? dataPath('purpose') : join(dir, 'purpose'), 'rooms', roomDir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'purpose-state.json'), JSON.stringify({ drives: { [need]: 0.9 } }))
}

test('心情按机器人（platform + botId）隔离：不同机器人的心情与存储文件互不串扰', async () => {
  assert.equal(api.getConfig().persona.dataOwner, 'dafeiyu')
  const botA = { platform: 'qq', botId: 'adapter-onebot' }
  const botB = { platform: 'qq', botId: 'bot-shoko' }
  api.mood.nudge(20, '主人夸她可爱', '', botA)
  assert.match(api.mood.state(botA).reason, /主人夸她可爱/)
  assert.ok(
    existsSync(dataPath('modules-data', 'mood', 'bots', 'qq', 'adapter-onebot', 'mood.json')),
  )
  assert.doesNotMatch(api.mood.state(botB).reason || '', /主人夸她可爱/)
  api.mood.nudge(-10, '下雨了', '', botB)
  assert.ok(existsSync(dataPath('modules-data', 'mood', 'bots', 'qq', 'bot-shoko', 'mood.json')))
  assert.match(api.mood.state(botA).reason, /主人夸她可爱/)
  assert.match(api.mood.state(botB).reason, /下雨了/)
})

test('目的引擎的状态跟着人格走：「心里想要什么」只注入到自己身上', async () => {
  await use('dafeiyu')
  drives(dataDir, 'connect')
  assert.match(await turn(), /你最近心里比较想要：陪/)
  await use('shoko')
  assert.doesNotMatch(await turn(), /你最近心里比较想要/, '翔子还没有自己的目的状态')
  drives(shokoDir(), 'share')
  assert.match(await turn(), /你最近心里比较想要：分享/)
  await use('dafeiyu')
  assert.match(await turn(), /你最近心里比较想要：陪/)
})

test('「心里想要」通过系统提醒注入，不进静态系统提示词也不污染用户正文；后台会话不加', async () => {
  await use('dafeiyu')
  drives(dataDir, 'connect')
  for (const kind of ['private', 'social', 'group_owner'])
    assert.doesNotMatch(fake.variables.get(`aurabot_rules_${kind}`)(), /心里比较想要/, kind)
  assert.match(await turn(), /你最近心里比较想要：陪/)
  const content = await api.modules.filter(
    'prompt',
    [{ type: 'text', text: '【私聊】主人：在吗' }],
    {
      target,
      chat: { kind: 'private', userId: OWNER, chatId: `private:${OWNER}#qq/adapter-onebot` },
      sessionId: 's',
    },
  )
  assert.doesNotMatch(content.map((c) => c.text).join('\n'), /心里比较想要/, '不再混入用户消息正文')
  assert.doesNotMatch(
    api.modules.contextFor({
      target,
      chat: { kind: 'system', chatId: 'system:diary' },
      sessionId: 's',
    }),
    /心里比较想要/,
  )
})

test('autotelic 账本按当时的文件取：换了人格就换一本，切回来接着记', (t) => {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-ledger-'))
  t.after(() => cleanupDir(dir))

  const mkBook = (file) => createBook({ file, now: () => Date.now() })
  const fileA = join(dir, 'a', 'ledger.json')
  const bA = mkBook(fileA)
  bA.heartbeat('大肥鱼的一拍')
  const fileB = join(dir, 'b', 'ledger.json')
  const bB = mkBook(fileB)
  assert.equal(bB.meta().ticks.length, 0, '翔子的账本是空的')
  bB.heartbeat('翔子的一拍')
  const bA2 = mkBook(fileA)
  assert.deepEqual(
    bA2.meta().ticks.map((x) => x.outcome),
    ['大肥鱼的一拍'],
  )
  assert.deepEqual(
    JSON.parse(readFileSync(fileB, 'utf8')).ticks.map((x) => x.outcome),
    ['翔子的一拍'],
  )
})

test('autotelic 日志按当时的目录写', (t) => {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-journal-'))
  t.after(() => cleanupDir(dir))
  let base = join(dir, 'a')
  const journal = createJournal(() => base)
  journal.write('daily', '2026-11-13', '大肥鱼的一天')
  base = join(dir, 'b')
  assert.equal(journal.exists('daily', '2026-11-13'), false)
  base = join(dir, 'a')
  assert.equal(journal.read('daily', '2026-11-13'), '大肥鱼的一天')
})
