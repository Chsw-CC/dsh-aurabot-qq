import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

async function until(read) {
  for (let i = 0; i < 200; i++) {
    const value = await read()
    if (value) return value
    await delay(75)
  }
  assert.fail('等待沙盒回执超时')
}

test('从沙盒私聊发到平台，再追问时主模型看到上轮实际气泡', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-sandbox-conversation-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  const first = '我就赌气三秒，三秒后还理你。'
  const second = '是我说自己只赌气三秒。'
  const fake = createFakeDsh({
    brain: async ({ text }) =>
      '<message>' + (text.includes('三秒什么') ? second : '沙盒风格测试草稿') + '</message>',
  })
  t.after(() => {
    fake.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  const fixture = join(root, 'modules', 'bubble-probe')
  mkdirSync(fixture, { recursive: true })
  writeFileSync(
    join(fixture, 'package.json'),
    JSON.stringify({
      name: 'bubble-probe',
      type: 'module',
      main: 'index.mjs',
      aurabot: { api: 3 },
    }),
  )
  writeFileSync(
    join(fixture, 'index.mjs'),
    [
      'export function apply(ctx) {',
      "ctx.on('before-send', (event) => { for (const el of event.elements) {",
      "if (el.type === 'text' && el.attrs.content === '沙盒风格测试草稿') el.attrs.content = " +
        JSON.stringify(first),
      '} })',
      '}',
    ].join('\n'),
  )
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({
      enabled: true,
      modules: { 'bubble-probe': { enabled: true } },
      chat: { maxInputWaitSec: 1 },
      voice: { enabled: false },
      owners: [{ platform: 'sandbox', userId: 'admin' }],
    }),
  )
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  const endpoint = await until(async () => {
    const state = await (await fake.call('/sandbox/status')).json()
    return state.connected && state.url
  })
  const send = async (text) => {
    const r = await fetch(endpoint + '/_sandbox/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'private', userId: 'admin', userName: '小学', text }),
    })
    assert.ok(r.ok)
  }
  const received = async (text) =>
    (await (await fetch(endpoint + '/_sandbox/state')).json()).messages.some(
      (m) => m.direction === 'out' && m.content.includes(text),
    )
  await send('大肥鱼，笨笨。')
  await until(() => received(first))
  await send('三秒什么？')
  await until(() => received(second))
  const next = fake.turns.findLast((turn) => turn.userText.includes('三秒什么'))
  assert.ok(next.userText.includes('实际送达内容与模型原稿不同'))
  assert.ok(next.userText.includes(first))
  assert.ok(!next.userText.includes('沙盒风格测试草稿'))
  await send('听懂啦')
  await until(() => fake.turns.some((turn) => turn.userText.includes('听懂啦')))
  const after = fake.turns.findLast((turn) => turn.userText.includes('听懂啦'))
  assert.doesNotMatch(after.userText, /实际送达内容与模型原稿不同/)
  assert.ok(!after.userText.includes(second))
})

test('沙盒同名群友交错发言，提交给模型的 XML 每人只携带一次资料', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-sender-window-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  const fake = createFakeDsh({ brain: async () => '<message>三点见。</message>' })
  t.after(() => {
    fake.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  const channelId = 'sandbox-1'
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({
      enabled: true,
      owners: [{ platform: 'sandbox', userId: '10001' }],
      inboundAccess: { groups: [{ platform: 'sandbox', id: channelId }] },
      group: { proactiveEnabled: false, engagedEnabled: false, interjectChance: 0 },
      chat: { maxInputWaitSec: 1 },
      voice: { enabled: false },
    }),
  )
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  const endpoint = await until(async () => {
    const state = await (await fake.call('/sandbox/status')).json()
    return state.connected && state.url
  })
  const { self } = await (await fetch(endpoint + '/_sandbox/state')).json()
  const { bots } = await (await fake.call('/memory/bots')).json()
  const bot = bots.find((b) => b.platform === 'sandbox')
  assert.ok(bot)
  for (const [qq, alias] of [
    ['10001', '阿青'],
    ['10002', '小舟'],
  ]) {
    const score = qq === '10001' ? 64 : 58
    const profile = await (
      await fake.call('/persona/person/affinity', { ...bot, qq, score })
    ).json()
    assert.ok(profile.ok, profile.message)
    const saved = await (await fake.call('/persona/person/save', { ...bot, qq, alias })).json()
    assert.ok(saved.ok, saved.message)
  }
  for (const [userId, text] of [
    ['10001', '周末去看展吧。'],
    ['10001', '我想看摄影展。'],
    ['10002', '我下午有空。'],
    ['10001', '@' + self.name + ' 三点见怎么样？'],
  ]) {
    const response = await fetch(endpoint + '/_sandbox/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'group', channelId, userId, userName: '小林', text }),
    })
    assert.ok(response.ok)
  }
  const turn = await until(() => fake.turns.find((v) => v.userText.includes('三点见怎么样')))
  const lines = turn.userText.split('\n').filter((line) => line.startsWith('<message '))
  t.diagnostic(lines.join('\n'))
  assert.equal(lines.length, 4)
  assert.match(
    lines[0],
    /userId="10001" userName="小林" alias="阿青" role="owner" authority="5" affinity="/,
  )
  assert.match(
    lines[2],
    /userId="10002" userName="小林" alias="小舟" role="member" authority="1" affinity="/,
  )
  for (const i of [1, 3])
    assert.match(lines[i], /^<message id="[^"]+" userId="10001" time="[^"]+">/)
})
