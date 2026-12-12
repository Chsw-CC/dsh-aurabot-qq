import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'

const OWNER = '10000001'
const BOT_A = { platform: 'qq', botId: 'adapter-onebot' }
const BOT_B = { platform: 'qq', botId: 'bot-xiaoxing' }
const KEY_A = JSON.stringify([BOT_A.platform, BOT_A.botId])
const KEY_B = JSON.stringify([BOT_B.platform, BOT_B.botId])
let fake
let api
let reply = 'normal'
const asked = []

async function* stream({ system, messages }) {
  const text = messages[0].content[0].text
  let out = '[]'
  if (system.includes('换人格时整理记忆')) {
    asked.push({ system, text })
    if (reply === 'garbage') out = '我看不懂'
    else {
      const rows = [...text.matchAll(/^\[([^\]]+)\] (?:[^：\n]{1,24}：)?(.*)$/gm)].map(
        ([, id, t]) => {
          if (t.includes('说话爱用')) return { id, op: 'drop', reason: '旧人格的口癖' }
          if (t.startsWith('我是大肥鱼，'))
            return {
              id,
              op: 'rewrite',
              text: t.replace('我是大肥鱼，答应', '我答应过'),
              reason: '改人称',
            }
          return { id, op: 'keep', reason: '和旧人格无关' }
        },
      )
      out = JSON.stringify(reply === 'skip-one' ? rows.slice(1) : rows)
    }
  }
  yield { type: 'text-delta', text: out }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

before(async () => {
  const dataDir = tempV2Dir(join(tmpdir(), 'aurabot-inherit-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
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
      ext: { 'adapter-onebot': { httpUrl: 'http://127.0.0.1:9', wsUrl: 'ws://127.0.0.1:9' } },
    }),
  )
  fake = createFakeDsh({ brain: async () => '<message>嗯</message>' })
  fake.ctx.llm.stream = stream
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready

  for (const text of ['主人喜欢吃辣', '我是大肥鱼，答应主人六点播报比赛', '大肥鱼说话爱用 hhh']) {
    assert.equal(
      (
        await fake.call(`/memory/add?platform=${BOT_A.platform}&botId=${BOT_A.botId}`, {
          text,
          about: OWNER,
          aboutName: '主人',
        })
      ).json().ok,
      true,
    )
  }
  assert.equal(
    (
      await fake.call(`/profiles/save?platform=${BOT_A.platform}&botId=${BOT_A.botId}`, {
        qq: OWNER,
        text: '小王，我的主人，爱吃辣',
      })
    ).json().ok,
    true,
  )
})

after(() => {
  fake?.dispose()
  setTimeout(() => process.exit(0), 200).unref()
})

const call = async (path, body) => (await fake.call(path, body)).json()
const memoriesOf = async (bot) =>
  (await call(`/memories?platform=${bot.platform}&botId=${bot.botId}`)).items
    .filter((m) => !m.invalidAt)
    .map((m) => m.text)
async function runAll(plan) {
  const results = []
  for (let index = 0; index < plan.batches.length; index++) {
    const r = await call('/memory/inherit/batch', { from: plan.from, to: plan.to, index })
    assert.equal(r.ok, true, JSON.stringify(r))
    results.push(...r.results)
  }
  return results
}

test('计划：按块列出要整理的，给出调用次数和 token 粗估；不能从同一机器人继承', async () => {
  const plan = await call('/memory/inherit/plan', { fromBot: BOT_A, toBot: BOT_B })
  assert.equal(plan.ok, true, JSON.stringify(plan))
  assert.deepEqual(
    [plan.from, plan.to, plan.fromName, plan.toName],
    [KEY_A, KEY_B, 'qq/adapter-onebot', 'qq/bot-xiaoxing'],
  )
  assert.deepEqual(
    plan.batches.map((b) => [b.label, b.count]),
    [
      ['记忆', 3],
      ['人物档案', 1],
    ],
  )
  assert.equal(plan.records, 4)
  assert.equal(plan.calls, 2)
  assert.ok(plan.tokens > 0)
  assert.equal((await call('/memory/inherit/plan', { fromBot: BOT_A, toBot: BOT_A })).ok, false)
  assert.equal((await call('/memory/inherit/plan', { from: 'nobody' })).ok, false)
})

test('整理：提示词按块写；人称改了、旧口癖丢了，目标机器人尚未写入', async () => {
  asked.length = 0
  const plan = await call('/memory/inherit/plan', { fromBot: BOT_A, toBot: BOT_B })
  const results = await runAll(plan)
  assert.equal(asked.length, 2, '一块一次')
  assert.match(asked[0].system, /qq\/adapter-onebot/)
  assert.match(asked[0].system, /qq\/bot-xiaoxing/)
  const byText = Object.fromEntries(results.map((r) => [r.text, r]))
  assert.equal(byText['我是大肥鱼，答应主人六点播报比赛'].next, '我答应过主人六点播报比赛')
  assert.equal(byText['大肥鱼说话爱用 hhh'].op, 'drop')
  assert.equal(byText['主人喜欢吃辣'].op, 'keep')
  assert.deepEqual(await memoriesOf(BOT_B), [], '只是预览，目标机器人还什么都没有')
})

test('提交：只存勾选的，字段照抄；来源机器人的记忆不动；重复提交不重复', async () => {
  const plan = await call('/memory/inherit/plan', { fromBot: BOT_A, toBot: BOT_B })
  const picks = (await runAll(plan))
    .filter((r) => r.op === 'keep' || r.op === 'rewrite')
    .map((r) => ({ id: r.id, text: r.next }))
  const r = await call('/memory/inherit/commit', { from: plan.from, to: plan.to, items: picks })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(r.added, 3)
  assert.deepEqual(
    (await memoriesOf(BOT_B)).sort(),
    ['主人喜欢吃辣', '我答应过主人六点播报比赛'].sort(),
  )
  const promise = (
    await call(`/memories?platform=${BOT_B.platform}&botId=${BOT_B.botId}`)
  ).items.find((m) => m.text === '我答应过主人六点播报比赛')
  assert.equal(promise.about, OWNER)
  assert.equal(promise.from.persona, KEY_A)
  assert.ok(
    (await call(`/profiles?platform=${BOT_B.platform}&botId=${BOT_B.botId}`)).list.some(
      (p) => p.qq === OWNER && /爱吃辣/.test(p.text),
    ),
    '人物档案也继承了',
  )
  const again = await call('/memory/inherit/commit', { from: plan.from, to: plan.to, items: picks })
  assert.equal(again.added, 0)
  assert.equal((await memoriesOf(BOT_B)).length, 2)
  assert.deepEqual(
    (await memoriesOf(BOT_A)).sort(),
    ['主人喜欢吃辣', '我是大肥鱼，答应主人六点播报比赛', '大肥鱼说话爱用 hhh'].sort(),
    '来源机器人记忆不动',
  )
})

test('模型漏掉的条目标成 missing 带原文；回复不是 JSON 这一批算失败，可以重试', async () => {
  const plan = await call('/memory/inherit/plan', { fromBot: BOT_A, toBot: BOT_B })
  reply = 'skip-one'
  const first = await call('/memory/inherit/batch', { from: plan.from, to: plan.to, index: 0 })
  assert.equal(first.results[0].op, 'missing')
  assert.equal(first.results[0].next, first.results[0].text)
  reply = 'garbage'
  const bad = await call('/memory/inherit/batch', { from: plan.from, to: plan.to, index: 0 })
  assert.equal(bad.ok, false)
  assert.match(bad.message, /记忆这一批没整理成/)
  reply = 'normal'
  assert.equal(
    (await call('/memory/inherit/batch', { from: plan.from, to: plan.to, index: 0 })).ok,
    true,
  )
})

test('来源与目标机器人相同时：批次和提交均拒绝，不会误写入', async () => {
  assert.equal(
    (await call('/memory/inherit/batch', { fromBot: BOT_A, toBot: BOT_A, index: 0 })).ok,
    false,
  )
  const r = await call('/memory/inherit/commit', {
    fromBot: BOT_A,
    toBot: BOT_A,
    items: [{ id: 'm:x', text: '不该写进来' }],
  })
  assert.equal(r.ok, false)
  assert.match(r.message, /按机器人隔离/)
  assert.ok(!(await memoriesOf(BOT_A)).includes('不该写进来'))
})
