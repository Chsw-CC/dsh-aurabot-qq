import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GID, setup } from '../helpers/chat-impression.js'

test('清空群印象时一并清除经验和习惯，保留群名', (t) => {
  const s = setup(t, { extras: true })
  const mem = s.make()
  assert.equal(mem.saveChat(GID, { vibe: '新气氛' }).ok, true)
  let st = s.state()
  assert.equal(st.chats[GID].vibe, '新气氛')
  assert.equal(st.insights[GID].length, 1, '普通保存不动相处经验')
  assert.deepEqual(st.styles[GID], ['说话短'], '普通保存不动说话习惯')

  const r = mem.saveChat(GID, { clearAll: true })
  assert.equal(r.ok, true)
  assert.match(r.message, /已清空/)
  st = s.state()
  assert.equal(st.chats[GID].vibe, '')
  assert.equal(st.chats[GID].topics, '')
  assert.equal(st.chats[GID].impression, '')
  assert.equal(st.insights[GID], undefined, '相处经验被删')
  assert.equal(st.styles[GID], undefined, '说话习惯被删')
  assert.equal(st.insightNames[GID], '绘画群')
  const row = mem.chats().find(c => c.chatId === GID)
  assert.equal(row.impression, '')
  assert.deepEqual(row.insights, [])
  assert.deepEqual(row.styles, [])
})

test('单独切换自动整理不影响手工内容和其他机器人，清空不改变开关', t => {
  const s = setup(t)
  const mem = s.make()
  const other = 'group:777#qq/adapter-two'
  mem.saveChat(other, { vibe: '安静' })
  assert.equal(mem.saveChat(GID, { clearAll: 'false' }).ok, false)
  assert.equal(mem.saveChat(GID, { autoUpdate: 'false' }).ok, false)
  assert.equal(mem.saveChat(GID, { autoUpdate: false }).ok, true)
  assert.equal(s.state().chats[GID].vibe, '热闹')
  assert.equal(mem.saveChat(GID, { clearAll: true }).ok, true)
  assert.equal(s.state().chats[GID].autoUpdate, false)
  mem.saveChat(GID, { vibe: '手动编辑' })
  mem.saveChat(GID, { autoUpdate: true })
  assert.equal(s.state().chats[GID].vibe, '手动编辑')
  mem.saveChat(GID, { autoUpdate: null })
  assert.equal(s.state().chats[GID].autoUpdate, undefined)
  assert.equal(s.state().chats[other].vibe, '安静')
  assert.equal(s.state().chats[other].autoUpdate, undefined)
})
