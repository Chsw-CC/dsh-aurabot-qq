import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { schemaDefaults } from '../../src/core/config/shape/schema.ts'
import { apply, config } from '../../packages/modules/autotelic/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('runRound 真实回路：观察窗口足够时走到决策环，不因 planner 未定义整轮 failed', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-autotelic-round-'))
  t.after(() => cleanupDir(root))
  let modelCalls = 0
  const bots = [{ platform: 'sandbox', id: 'test' }]
  let heartbeat
  const api = {
    bots: { list: () => bots },
    config: schemaDefaults(config),
    root: { config: { inboundAccess: { allBots: [{ platform: 'qq', botId: 'one' }], blockedUsers: [] } } },
    dataDir: (...parts) => join(root, 'modules-data', 'autotelic', ...parts),
    chat: {
      runSystemTurn: async () => {
        modelCalls++
        return '今天天气不错。'
      },
    },
    get() {},
    provide() {},
    server: { get() {}, post() {} },
    setInterval(fn, ms) {
      if (ms === 60_000) heartbeat = fn
    },
    tool() {},
    logger: { debug() {}, info() {}, warn() {} },
  }
  const exported = apply(api, api.config)

  const dataDir = api.dataDir('')
  mkdirSync(dataDir, { recursive: true })
  const ts = Date.now()
  const lines = [
    { id: 'o1', ts, source: 'chat', tag: '生活', text: '第一次见一群之中', salience: 0.3 },
    {
      id: 'o2',
      ts: ts + 1000,
      source: 'chat',
      tag: '生活',
      text: '这好像不是奶茶就是奶龙',
      salience: 0.25,
    },
  ]
  writeFileSync(
    join(dataDir, 'observations.jsonl'),
    lines.map((l) => JSON.stringify({ ...l, chatId: 'group:8#qq/one', scopeId: JSON.stringify(['group:8#qq/one', '', '']) })).join('\n') + '\n',
    'utf8',
  )

  await heartbeat()
  assert.equal((await exported.runRound('定时回味', { scheduled: true })).outcome, 'skipped-no-bot')
  assert.equal(modelCalls, 0)
  bots.push({ platform: 'qq', id: 'one' })
  const r = await exported.runRound('测试一轮')

  assert.equal(
    r.outcome,
    'all-dead',
    `应走到决策环并按全灭收场（实际 ${r.outcome}${r.error ? '：' + r.error.message : ''}）`,
  )
  assert.ok(
    (r.deadReasons || []).some((d) => String(d).includes('JSON')),
    '全灭原因应来自回包解析，而非内部错误',
  )
  const calls = modelCalls
  assert.ok(calls > 0)
  const unchanged = await exported.runRound('定时回味', { scheduled: true })
  assert.equal(unchanged.outcome, 'skipped-unchanged')
  assert.equal(modelCalls, calls)

  const turns = []
  api.chat.runSystemTurn = async (name, title, input, options) => {
    turns.push({ name, input, options })
    if (name === 'autotelic-intent') return JSON.stringify([{
      title: '核实之前聊到的话题', tag: '生活', reason: '两次提及', want: '理清前因后果', evidence: ['o1', 'o2'],
    }])
    if (name === 'autotelic-gate') return JSON.stringify([{ i: 1, verdict: 'pass', why: '可以核实' }])
    return JSON.stringify({ done: false, waiting: true, observation: '资料不足' })
  }
  const attempt = await exported.runRound('手动')
  assert.equal(attempt.results?.[0]?.status, 'blocked', JSON.stringify(attempt))
  assert.deepEqual(turns.map(t => t.name), ['autotelic-intent', 'autotelic-gate', 'autotelic-act'])
  for (const turn of turns) {
    assert.equal(turn.options.noTools, true)
    assert.equal(turn.options.roomTarget.id, '8')
  }
  assert.match(turns[2].input, /第一次见一群之中.*奶龙/)
  const replay = await exported.runRound('手动')
  assert.equal(replay.results?.[0]?.status, 'blocked')
  assert.equal(turns.filter(t => t.name === 'autotelic-act').length, 1)
  assert.equal((await exported.runRound('定时回味', { scheduled: true })).outcome, 'skipped-unchanged')
})

test('#792 只提交行动单的依据，缺资料时停在等待，不追加复盘或重试', async () => {
  const { createExecV5 } = await import('../../packages/modules/autotelic/impl/exec/index.ts')
  const requests = []
  const exec = createExecV5({ hub: { async runSystemTurn(...args) {
    requests.push(args)
    return JSON.stringify({ waiting: true, observation: '缺少后续' })
  } } })
  const ticket = { id: 't1', tag: '生活', evidence: ['1', '2'], steps: [{ desc: '核实话题', level: 'read-only' }] }
  let reviews = 0, blocked = 0
  const plan = { reviewRound: () => reviews++, onBlocked: () => blocked++ }
  assert.equal((await exec.run(ticket, { plan })).status, 'blocked')
  assert.equal(requests.length, 0)
  const target = { platform: 'qq', botId: 'one', type: 'group', id: '8' }
  const resolveEvidence = () => ({ target, rows: [{ text: '早上的观察' }, { text: '晚上的观察' }] })
  assert.equal((await exec.run(ticket, { plan: { ...plan, resolveEvidence } })).status, 'blocked')
  assert.equal(requests.length, 1)
  assert.match(requests[0][2], /早上的观察.*晚上的观察/)
  assert.equal(requests[0][3].noTools, true)
  assert.deepEqual(requests[0][3].roomTarget, target)
  assert.equal(reviews, 0)
  assert.equal(blocked, 2)
})
