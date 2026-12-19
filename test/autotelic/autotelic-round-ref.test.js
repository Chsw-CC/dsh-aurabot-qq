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
    root: { config: {} },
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
    lines.map((l) => JSON.stringify(l)).join('\n') + '\n',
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
})
