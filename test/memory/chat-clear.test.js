import { dataDir as dataPath } from '../../src/core/store/index.ts'
import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../../src/core/config/index.ts'
import { createMemoryStore } from '../helpers/memory-engine.js'
import { readMemoryState } from '../helpers/memory-state.js'
import { cleanupDir } from '../helpers/cleanup.js'

const OWNER = '10000001'
const log = { info() {}, warn() {}, debug() {} }
const GID = 'group:777#qq/adapter-onebot'

function setup(t, withExtras = true) {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-chat-clear-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const now = Date.now()
  const initial = {
    rev: 1,
    items: [],
    chats: {
      [GID]: { vibe: '热闹', topics: '画画', impression: '很友好', updatedAt: now - 300 },
    },
  }
  if (withExtras) {
    initial.insights = {
      [GID]: [{ id: 'i1', text: '先接梗', at: now }],
    }
    initial.styles = { [GID]: ['说话短'] }
    initial.insightNames = { [GID]: '绘画群' }
  }
  writeFileSync(join(dir, 'memories.json'), JSON.stringify(initial))
  const cfg = normalize({ owners: [{ platform: 'qq', userId: String(OWNER) }], memory: { dailyConsolidate: false } })
  const hub = { groupNames: new Map(), chatLogDays: () => [], chatLogOf: () => [] }
  const make = () => createMemoryStore({ getConfig: () => cfg, hub, log })
  const state = () => readMemoryState(dir)
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  return { make, state, now }
}

test('清空群印象：clearAll 连相处经验/说话习惯/群名一起清，普通保存仍只动三字段', (t) => {
  const s = setup(t)
  const mem = s.make()
  // 普通保存（不带 clearAll）应保留 insights/styles/names
  assert.equal(mem.saveChat(GID, { vibe: '新气氛' }).ok, true)
  let st = s.state()
  assert.equal(st.chats[GID].vibe, '新气氛')
  assert.equal(st.insights[GID].length, 1, '普通保存不动相处经验')
  assert.deepEqual(st.styles[GID], ['说话短'], '普通保存不动说话习惯')

  // clearAll 全清
  const r = mem.saveChat(GID, { clearAll: true })
  assert.equal(r.ok, true)
  assert.match(r.message, /已清空/)
  st = s.state()
  assert.equal(st.chats[GID].vibe, '')
  assert.equal(st.chats[GID].topics, '')
  assert.equal(st.chats[GID].impression, '')
  assert.equal(st.insights[GID], undefined, '相处经验被删')
  assert.equal(st.styles[GID], undefined, '说话习惯被删')
  assert.equal(st.insightNames[GID], undefined, '群名被删')
  // 群里即使还列着（社交历史来源），印象字段也全空
  const row = mem.chats().find((c) => c.chatId === GID)
  if (row) {
    assert.equal(row.vibe, '')
    assert.equal(row.topics, '')
    assert.equal(row.impression, '')
    assert.deepEqual(row.insights, [])
    assert.deepEqual(row.styles, [])
  }
})

test('clearAll + noRegen 留下标记，且消息说明不再生成', (t) => {
  const s = setup(t)
  const mem = s.make()
  const r = mem.saveChat(GID, { clearAll: true, noRegen: true })
  assert.match(r.message, /不再自动/)
  assert.equal(s.state().chats[GID].noRegen, true)
  // 再普通保存一次（比如手动编辑）不应丢掉标记
  mem.saveChat(GID, { vibe: '手动加的' })
  assert.equal(s.state().chats[GID].noRegen, true, '后续普通编辑保留不再生标记')
  // 不带 noRegen 的 clearAll 会清掉标记（重新允许生成）
  mem.saveChat(GID, { clearAll: true })
  assert.equal(s.state().chats[GID].noRegen, undefined)
})

test('无 extras 时 clearAll 也不报错', (t) => {
  const s = setup(t, false)
  const mem = s.make()
  assert.equal(mem.saveChat(GID, { clearAll: true, noRegen: true }).ok, true)
  assert.equal(s.state().chats[GID].noRegen, true)
})
