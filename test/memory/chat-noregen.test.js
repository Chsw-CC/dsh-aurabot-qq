import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GID, setup } from '../helpers/chat-impression.js'

for (const [autoUpdate, global, allowed] of [
  [undefined, true, true],
  [true, false, false],
  [false, true, false],
]) {
  test(`群印象自动整理：本群 ${autoUpdate}，全局 ${global}`, async t => {
    const s = setup(t, { autoUpdate, global })
    const mem = s.make()
    const r = await mem.consolidate({ includeToday: true })
    assert.equal(r.ok, true)
    const st = s.state()
    assert.equal(st.chats[GID].vibe, allowed ? '轻松' : '热闹')
    assert.equal(st.insights?.[GID]?.length || 0, allowed ? 1 : 0)
    assert.deepEqual(st.styles?.[GID] || [], allowed ? ['短句'] : [])
    assert.equal(s.requests.some(req => req.includes('挑出以后值得记住的事实')), true)
    assert.equal(s.requests.some(req => req.includes('已有群印象')), allowed)
    assert.equal(s.requests.some(req => req.includes('chat.impression')), allowed)
    assert.equal(s.requests.some(req => req.includes('怎么相处更好')), allowed)
  })
}

test('回顾期间清空并重新开启，旧请求不得恢复已清除的经验', async t => {
  const s = setup(t, {
    onRequest() {
      if (!s.requests.at(-1).includes('怎么相处更好')) return
      mem.saveChat(GID, { clearAll: true, autoUpdate: false })
      mem.saveChat(GID, { autoUpdate: true })
    },
  })
  const mem = s.make()
  await mem.consolidate({ includeToday: true })
  const st = s.state()
  assert.equal(st.chats[GID].autoUpdate, true)
  assert.equal(st.chats[GID].impression, '')
  assert.equal(st.insights?.[GID], undefined)
  assert.equal(st.styles?.[GID], undefined)
})

test('提炼期间清空，不回写旧印象，也不再按这批旧消息发起回顾', async t => {
  const s = setup(t, {
    onRequest() {
      if (s.requests.at(-1).includes('挑出以后值得记住的事实'))
        mem.saveChat(GID, { clearAll: true })
    },
  })
  const mem = s.make()
  await mem.consolidate({ includeToday: true })
  assert.equal(s.state().chats[GID].impression, '')
  assert.equal(s.requests.some(req => req.includes('怎么相处更好')), false)
})
