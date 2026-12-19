import { tempV2Dir } from '../helpers/v2-data.js'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../../src/core/config/index.ts'
import { createMemoryStore } from '../helpers/memory-engine.js'
import { readMemoryState } from '../helpers/memory-state.js'
import { cleanupDir } from '../helpers/cleanup.js'

const OWNER = '10000001'
const A = '30000001'
const BOT = '20000001'
const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const log = { info() {}, warn() {}, debug() {} }

function setup(t, patch = {}) {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-memory-fair-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const logs = new Map()
  const calls = []
  const cfg = normalize({
    owners: [{ platform: 'qq', userId: String(OWNER) }],
    model: { provider: 'p', model: 'm' },
    memory: {
      dailyConsolidate: true,
      extractDailyBatches: 24,
      gistEnabled: false,
      shortTerm: false,
      compress: false,
    },
    ...patch,
  })

  const hub = {
    chatLogDays: () => [...logs.keys()].sort(),
    chatLogOf: (d) => logs.get(d) || [],
    deleteChatLog: (d) => logs.delete(d),
    speakersOf: () => [],
  }
  const dsh = {
    get: () => null,
    llm: {
      async *stream({ system, messages }) {
        const text = messages[0].content[0].text
        calls.push({ system, text })
        yield {
          type: 'text-delta',
          text: system.includes('整理长期记忆') ? '[]' : '{"insights":[],"style":[]}',
        }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  }
  const make = () => createMemoryStore({ dsh, getConfig: () => cfg, hub, log })
  t.after(() => {
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  return { cfg, logs, calls, make, state: () => readMemoryState(dir) }
}

const row = (chatId, uid, text, t) => ({ chatId, uid, who: uid === BOT ? 'bot' : '小明', text, t })
const extractCalls = (s) => s.calls.filter((x) => x.system.includes('整理长期记忆'))
const lines = (chatId, uid, prefix, n, start) =>
  Array.from({ length: n }, (_, i) => row(chatId, uid, `${prefix}-${i}-结束`, start + i))

test('自主整理仅处理当前群最新一批，不追赶积压或处理其他私聊', async (t) => {
  const s = setup(t)
  const start = Date.now() - 3 * 3600_000
  const room = 'group:999#qq/adapter-onebot'
  const group = lines(room, '888', '大群消息', 2000, start)
  const priv = lines(`private:${A}#qq/adapter-onebot`, A, '私聊消息', 40, start + 1)
  s.logs.set(dayKey(), [...group, ...priv])
  const mem = s.make()
  await mem.tick()
  assert.equal(s.calls.length, 0)
  await mem.organizeMemory(room)
  await s.make().organizeMemory(room)
  assert.equal(s.calls.length, 1)
  assert.match(s.calls[0].text, /大群消息-1999-结束/)
  assert.doesNotMatch(s.calls[0].text, /私聊消息|大群消息-1919-结束/)
  assert.equal(s.calls[0].text.match(/大群消息/g).length, 80)
})

test('当前会话的查询、停用、调试及无有效新发言都不触发整理', async (t) => {
  const s = setup(t)
  const room = 'group:999#qq/adapter-onebot'
  const rows = lines(room, '888', '新话题', 4, Date.now() - 10000)
  s.logs.set(dayKey(), rows)
  const mem = s.make()
  mem.lookupChat({ kind: 'group', chatId: room }, '')
  s.cfg.memory.dailyConsolidate = false
  assert.equal((await mem.organizeMemory(room)).ok, false)
  s.cfg.memory.dailyConsolidate = true
  s.cfg.debug = true
  assert.equal((await mem.organizeMemory(room)).ok, false)
  s.cfg.debug = false
  for (const line of rows) line.forgottenAt = Date.now()
  rows.push(row(room, BOT, '自己的发言', Date.now()))
  await mem.organizeMemory(room)
  assert.equal(s.calls.length, 0)
  assert.equal(s.state().extractBatches, undefined)
})

test('#31 手动整理：同一窗口内私聊先于群聊，群流水不会占满首轮', async (t) => {
  const s = setup(t)
  const start = Date.now() - 3 * 3600_000
  const group = lines('group:999#qq/adapter-onebot', '888', '大群消息', 40, start)
  const priv = lines(`private:${A}#qq/adapter-onebot`, A, '私聊消息', 40, start + 1)
  s.logs.set(dayKey(), [...group, ...priv])
  const result = await s.make().consolidate({ includeToday: true })
  assert.equal(result.ok, true)
  const calls = extractCalls(s)
  assert.ok(calls.length >= 2)
  assert.match(calls[0].text, /私聊消息-0-结束/, '整理路径也要私聊先排队')
})

test('#31 总预算仍由 extractDailyBatches 控制，旧配置默认值不变', async (t) => {
  const s = setup(t, {
    memory: {
      dailyConsolidate: true,
      consolidateTimes: [],
      extractDailyBatches: 3,
      gistEnabled: false,
      shortTerm: false,
      compress: false,
    },
  })
  const start = Date.now() - 3 * 3600_000
  const group = lines('group:999#qq/adapter-onebot', '888', '大群消息', 190, start)
  const priv = lines(`private:${A}#qq/adapter-onebot`, A, '私聊消息', 40, start + 1)
  s.logs.set(dayKey(), [...group, ...priv])
  const mem = s.make()
  await mem.consolidate({ includeToday: true })
  assert.equal(extractCalls(s).length, 3)
  assert.match(extractCalls(s)[0].text, /私聊消息/)
  assert.equal(s.state().extractBatches.count, 3)
  await mem.tick()
  assert.equal(extractCalls(s).length, 3, '日预算用完后下一分钟不再调模型')
  assert.equal(normalize({}).memory.extractDailyBatches, 24)
})

test('旧流水混有沙盒时，自主整理和后台补漏都只提取真实账号的发言', async (t) => {
  const s = setup(t)
  s.cfg.memory.reviewFallback = true
  const start = Date.now() - 3 * 3600_000
  const room = 'group:999#sandbox/one'
  const log = lines(room, '888', '沙盒里的测试语句', 60, start)
  s.logs.set(dayKey(), log)
  const mem = s.make()
  assert.equal((await mem.organizeMemory(room)).ok, false)
  await mem.catchUp()
  assert.equal(s.calls.length, 0)
  log.push(...lines('group:999#qq/one', '888', '真实账号发言', 60, start + 500))
  await mem.catchUp()
  assert.equal(s.calls.length, 1)
  assert.match(s.calls[0].text, /真实账号发言/)
  assert.doesNotMatch(s.calls[0].text, /沙盒里的测试语句/)
})
