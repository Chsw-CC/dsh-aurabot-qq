import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../../src/core/config/index.ts'
import { createMemoryStore } from '../helpers/memory-engine.js'
import { readMemoryState } from '../helpers/memory-state.js'
import { tempV2Dir } from '../helpers/v2-data.js'
import { cleanupDir } from '../helpers/cleanup.js'

const OWNER = '10000001'
const A = '30000001'
const B = '30000002'
const C = '30000003'
const GID = 'group:777#qq/adapter-onebot'
const log = { info() {}, warn() {}, debug() {} }
const dayKey = (at) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function setup(t, noRegen) {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-chat-noregen-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const now = Date.now()
  // 群聊记录：3 个不同的人发言，满足群印象提炼条件
  const rows = [
    { uid: A, who: '甲', text: '今天游戏打折', chatId: GID, t: now - 3000 },
    { uid: B, who: '乙', text: '我也看到了', chatId: GID, t: now - 2000 },
    { uid: C, who: '丙', text: '真划算', chatId: GID, t: now - 1000 },
  ].map((r) => ({ ...r, selfId: 'adapter-onebot' }))
  const initial = {
    rev: 1,
    items: [],
    chats: noRegen
      ? { [GID]: { vibe: '', topics: '', impression: '', noRegen: true, updatedAt: now } }
      : {},
  }
  writeFileSync(join(dir, 'memories.json'), JSON.stringify(initial))
  const cfg = normalize({
    owners: [{ platform: 'qq', userId: String(OWNER) }],
    ownerName: '主人',
    inboundAccess: { privateUsers: [A, B, C].map((id) => ({ platform: 'qq', botId: 'adapter-onebot', id })) },
    model: { provider: 'p', model: 'm' },
    memory: { keepChatlogDays: -1, chatImpression: true },
  })
  // mock LLM：提取那次返回带 chat 群印象的 JSON
  const dsh = {
    get: () => null,
    llm: {
      async *stream() {
        yield { type: 'text-delta', text: JSON.stringify({
          facts: [],
          chat: { vibe: '热闹慈善', topics: '打折', impression: '大家爱聊折扣' },
        }) }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  }
  const hub = {
    chatLogDays: () => [...new Set(rows.map((r) => dayKey(r.t)))],
    chatLogOf: (day) => rows.filter((r) => dayKey(r.t) === day),
    groupNames: new Map([['777', '游戏群']]),
    speakersOf: () => [],
    memoryResetAt: () => 0,
  }
  const make = () => createMemoryStore({ getConfig: () => cfg, dsh, hub, log })
  const state = () => readMemoryState(dir)
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  return { make, state }
}

for (const noRegen of [false, true])
  test(`群印象再生：noRegen=${noRegen} 时 consolidate 后群印象${noRegen ? '不' : '会'}写入`, async (t) => {
    const s = setup(t, noRegen)
    const mem = s.make()
    const r = await mem.consolidate({ includeToday: true })
    assert.equal(r.ok, true)
    const st = s.state()
    const chat = st.chats?.[GID] || {}
    if (noRegen) {
      assert.equal(chat.vibe, '', '标记不再生的群，vibe 不会被写回')
      assert.equal(chat.impression, '', '标记不再生的群，impression 不会被写回')
    } else {
      assert.equal(chat.vibe, '热闹慈善', '没标记的群正常生成印象')
    }
  })
