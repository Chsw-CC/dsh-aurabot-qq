import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tempV2Dir } from '../../helpers/v2-data.js'
import { testDatabase } from '../../helpers/database.js'
import { createSandboxServer } from '../../../packages/adapters/sandbox/server.ts'
import { sandboxAdapter } from '../../../packages/adapters/sandbox/index.ts'
import { startAdapter } from '../../../src/core/bot/adapter/contract.ts'
import { BotRegistry } from '../../../src/core/bot/instance/registry.ts'
import { normalize } from '../../../src/core/config/index.ts'
import { createPurposeScheduler } from '../../../packages/modules/purpose/scheduler.ts'
import {
  createPurposeState,
  ensurePurposeSchedule,
  evaluatePurposeTick,
  markPurposeSkip,
  normalizePurposeState,
  planNextFire,
} from '../../../packages/modules/purpose/impl/engine/plan/schedule.ts'
import { purposeConfig } from '../../../packages/modules/purpose/impl/module/config.ts'

const minute = 60_000
const at = (day, hour = 0, minutes = 0) => new Date(2026, 11, day, hour, minutes).getTime()
function seededRandom(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}
const config = purposeConfig({ speakUp: { awakeFrom: 8, awakeTo: 23, maxPerDay: 3 } })

test('夜间反复检查、跨日和恢复状态都保留有效排期，只顺延一次静默期内的到期机会', () => {
  for (const planned of [at(13, 8, 17), at(13, 15, 45), at(14, 12, 20)]) {
    let state = { ...createPurposeState(at(12, 23)), nextFireAt: planned }
    const random = () => assert.fail('已有有效排期，无需重新随机')
    for (let now = at(12, 23); now < at(13, 8, 17); now += minute) {
      state = normalizePurposeState(state, now)
      ensurePurposeSchedule(state, { now, config, random })
      const result = evaluatePurposeTick({ now, state, config, random })
      assert.equal(result.nextFireAt, planned)
      assert.equal(result.action, 'wait')
    }
  }
  const now = at(13, 2)
  const state = { ...createPurposeState(now), nextFireAt: now }
  const wait = evaluatePurposeTick({ now, state, config, random: () => 0.5 })
  assert.equal(wait.reason, 'quiet')
  assert.equal(wait.nextFireAt, at(13, 9, 38))
  markPurposeSkip(state, { now, ...wait })
  const restored = normalizePurposeState(state, now + minute)
  ensurePurposeSchedule(restored, { now: now + minute, config })
  assert.equal(restored.nextFireAt, wait.nextFireAt)
  const old = { ...restored, nextFireAt: at(13, 8) }
  ensurePurposeSchedule(old, { now: now + minute, config, random: () => 0.5 })
  assert.equal(old.nextFireAt, wait.nextFireAt)
  for (const missed of [at(12, 21), at(13, 2)]) {
    const overdue = { ...createPurposeState(at(12, 20)), nextFireAt: missed }
    const result = evaluatePurposeTick({
      now: at(13, 8),
      state: overdue,
      config,
      random: () => 0.5,
    })
    assert.equal(result.reason, 'quiet')
    assert.equal(result.nextFireAt, wait.nextFireAt)
  }
  const next = planNextFire({ now: at(13, 18), config, countToday: 3, random: () => 0.4 })
  assert.ok(next >= at(14, 8, 15) && next <= at(14, 11))
})

test('休息日重启后不会重新抽签，第二天可重新选择', () => {
  const now = at(13, 10)
  const state = createPurposeState(now)
  const rest = evaluatePurposeTick({ now, state, config, random: () => 0.1 })
  assert.equal(rest.reason, 'rest-day')
  const restored = normalizePurposeState(JSON.parse(JSON.stringify(state)), now)
  const env = { socialRandom: () => assert.fail('当天已经做过决定') }
  assert.equal(
    evaluatePurposeTick({ now: at(13, 15), state: restored, config, env }).reason,
    'rest-day',
  )
  assert.equal(
    evaluatePurposeTick({ now: at(14, 10), state: restored, config, random: () => 0.8 }).action,
    'run',
  )
})

test('以沙盒为测试传输，模拟真实账号连续七天核对主动私聊、静默和预约的实际收件时间', async (t) => {
  const previous = process.env.AURABOT_DATA_DIR
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-social-calendar-'))
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  t.mock.timers.enable({ apis: ['setInterval'] })
  const server = createSandboxServer({
    database: join(dir, 'sandbox.sqlite'),
    storage: await testDatabase(t),
  })
  await server.start()
  const controller = new AbortController()
  const bots = new BotRegistry()
  const lines = []
  let handle
  t.after(async () => {
    controller.abort()
    await handle?.dispose()
    await server.close()
  })
  let onInput
  handle = await startAdapter(
    bots,
    sandboxAdapter(server.prepareMedia, server.readAsset),
    { endpoint: server.url, platform: 'sandbox' },
    {
      signal: controller.signal,
      platform: 'sandbox',
      log() {},
      emitMessage(event) {
        if (event.type !== 'private' || event.userId !== 'admin') return
        lines.push({ role: 'user', speaker: '主人', text: event.content, at: Date.now() })
        onInput?.()
      },
    },
  )
  // 只有传输层使用本地回环。调度器应跳过真正的沙盒账号。
  const account = {
    platform: 'qq', id: 'one', selfId: handle.bot.selfId, status: 'online',
    sendPrivateMessage: handle.bot.sendPrivateMessage.bind(handle.bot),
  }
  const target = { type: 'private', platform: account.platform, botId: account.id, id: 'admin' }
  const cfg = normalize({
    enabled: true,
    owners: [
      { platform: 'sandbox', botId: handle.bot.id, userId: target.id },
      { platform: target.platform, botId: target.botId, userId: target.id },
    ],
    ext: { purpose: { enabled: true, minMaterials: 0 } },
  })
  const timeline = {
    enabled: () => true,
    read: () => ({
      room: 'sandbox-private',
      busy: false,
      revision: lines.length,
      messages: lines.slice(),
    }),
    record: (_target, _self, _persona, line) => lines.push(line),
  }
  const persona = {
    id: cfg.persona.current,
    name: '小鲸鱼',
    body: '喜欢一起探讨音乐、动画和最近发现的游戏。',
  }
  const services = new Map([
    ['room-timeline', timeline],
    ['persona', { current: () => persona }],
  ])
  let now = at(13)
  t.mock.method(Date, 'now', () => now)
  t.mock.method(Math, 'random', seededRandom(38751))
  const draw = seededRandom(40005)
  const generations = []
  const ctx = {
    scope: { isActive: true },
    root: { config: cfg },
    bots: {
      list: () => [handle.bot, account],
      get: (id, platform) => id === account.id && platform === account.platform ? account : bots.get(id, platform),
    },
    on() {},
    chat: { muted: () => false, connections: () => [handle.bot, account] },
    get: (k) => services.get(k),
    require: (k) => services.get(k),
    llm: {
      async generate() {
        generations.push(now)
        return [
          '<message>上次聊的曲子，后来听完了吗？</message>',
          '<message>周末想不想一起看新番？</message>',
          '<message>音乐会的票买好了吗？</message>',
        ][generations.length - 1]
      },
    },
  }
  const draws = []
  const start = () =>
    createPurposeScheduler(ctx, {
      getConfig: () => cfg,
      hub: ctx.chat,
      log: {
        info() {},
        warn(...args) {
          throw args.find((a) => a instanceof Error) ?? Error(args.join(' '))
        },
      },
      isMuted: () => false,
      personaText: () => persona.body,
      socialRandom: () => {
        const day = new Date(now).getDate()
        draws.push(day)
        return draw()
      },
    })
  const say = async (text) => {
    const received = Promise.withResolvers()
    onInput = received.resolve
    const response = await fetch(new URL('/_sandbox/send', server.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'private', userId: 'admin', text }),
    })
    assert.equal(response.ok, true)
    const timer = setTimeout(() => received.reject(Error('沙盒未收到私聊')), 5000)
    try {
      await received.promise
    } finally {
      clearTimeout(timer)
    }
    onInput = undefined
  }
  let scheduler = start()
  assert.ok(!scheduler.select({ ...target, platform: 'sandbox', botId: handle.bot.id }))
  const owner = () => scheduler.select(target)
  for (const [when, note] of [
    ['14 07:30', '带伞'],
    ['15 08:00', '打卡'],
    ['16 13:00', '取快递'],
  ]) {
    assert.equal(owner().addReminder('2026-12-' + when, note).ok, true)
  }
  assert.ok(owner().addIntention('2026-12-15 08:00', '早上问候', 'greeting').ok)
  const skips = []
  let lastPlan
  for (; now < at(20); now += minute) {
    if (now === at(15, 7, 40)) await say('早，今天已经到公司了')
    if (now === at(17, 11, 5)) await say('听完了，下周想去音乐会')
    if (now === at(13, 4)) {
      scheduler = start()
      assert.equal(owner().state().nextFireAt, lastPlan)
    }
    if (now % (30 * minute) === 0) await new Promise((resolve) => setImmediate(resolve))
    if ([at(14, 7, 30), at(15, 8), at(16, 13)].includes(now))
      await Promise.all([scheduler.tickAppointments(), scheduler.tick()])
    else await scheduler.tick()
    if (now === at(15, 7, 40)) {
      assert.deepEqual(owner().intentions(), [])
      assert.ok(
        owner()
          .reminders()
          .some((row) => row.at === at(15, 8)),
      )
      t.diagnostic('2026-12-15 07:40:00 收到私聊，取消 08:00 问候，保留打卡预约')
    }
    if (now === at(13)) lastPlan = owner().state().nextFireAt
    if (now % (60 * minute) === 0) {
      const { lastSkip } = owner().status()
      if (lastSkip && lastSkip.at !== skips.at(-1)?.[0]) skips.push([lastSkip.at, lastSkip.reason])
    }
  }
  const history = await (await fetch(new URL('/_sandbox/history?kind=private', server.url))).json()
  const out = history.messages.filter((m) => m.direction === 'out').sort((a, b) => a.at - b.at)
  const stamp = (ms) => new Date(ms).toLocaleString('sv-SE')
  for (const [time, reason] of [...skips, ...out.map((m) => [m.at, m.content])].sort(
    (a, b) => a[0] - b[0],
  ))
    t.diagnostic(stamp(time) + ' ' + reason)
  assert.deepEqual(
    out.filter((m) => m.content.includes('提醒你')).map((m) => m.at),
    [at(14, 7, 30), at(15, 8), at(16, 13)],
  )
  assert.deepEqual(
    out.filter((m) => !m.content.includes('提醒你')).map((m) => m.at),
    generations,
  )
  assert.equal(generations[0], lastPlan)
  assert.deepEqual(
    generations.map((ms) => new Date(ms).getDate()),
    [13, 17, 18],
  )
  assert.ok(
    generations.every(
      (ms) =>
        new Date(ms).getHours() >= 8 &&
        new Date(ms).getHours() < 23 &&
        ms !== at(new Date(ms).getDate(), 8),
    ),
  )
  assert.deepEqual(draws, [13, 16, 17, 18])
  for (const [day, reason] of [
    [14, 'awaiting-reply'],
    [15, 'already-chatted'],
    [16, 'rest-day'],
    [19, 'awaiting-reply'],
  ]) {
    assert.ok(
      skips.some(([ms, why]) => new Date(ms).getDate() === day && why === reason),
      reason,
    )
  }
  assert.deepEqual(owner().reminders(), [])
  assert.deepEqual(owner().intentions(), [])
  now = at(20, 7, 59)
  await say('买到票了')
  assert.ok(owner().addIntention('2026-12-20 08:00', '去看牙医', 'follow-up').ok)
  for (const note of ['带钥匙', '关窗']) assert.ok(owner().addReminder('2026-12-20 08:01', note).ok)
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  ctx.llm.generate = () => {
    started.resolve(true)
    return pending.promise
  }
  now = at(20, 8)
  const busy = scheduler.tick()
  assert.equal(await Promise.race([started.promise, busy]), true)
  now = at(20, 8, 1) - 5000
  await scheduler.tickAppointments()
  assert.equal(owner().reminders().length, 2)
  now = at(20, 8, 1)
  await Promise.all([scheduler.tickAppointments(), scheduler.tickAppointments()])
  assert.deepEqual(owner().reminders(), [])
  pending.resolve('<message>失效的草稿</message>')
  await busy
  assert.deepEqual(owner().intentions(), [])
  for (let i = 0; i < 6; i++) {
    now += minute
    await scheduler.tick()
  }
  const log = await (await fetch(new URL('/_sandbox/history?kind=private', server.url))).json()
  const delivered = log.messages.filter((m) => m.at >= at(20) && m.direction === 'out')
  assert.deepEqual(
    delivered.map((m) => m.content).sort(),
    ['提醒你：带钥匙', '提醒你：关窗'].sort(),
  )
  for (const m of delivered) {
    assert.equal(m.at, at(20, 8, 1))
    t.diagnostic(stamp(m.at) + ' ' + m.content)
  }
})
