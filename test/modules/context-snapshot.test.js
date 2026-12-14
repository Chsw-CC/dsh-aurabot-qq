import { test } from 'node:test'
import { decideGroupReply } from '../../src/chat/policy/rules/group.ts'
import assert from 'node:assert/strict'
import { sessionStreamProxy } from '../../src/core/llm/usage/proxy.ts'

test('只移除被后续运行时快照取代的提醒，保留真实消息、时间和工具结果', () => {
  const messages = Object.freeze(
    Array.from({ length: 20 }, (_, i) => [
      { role: 'user', source: { kind: 'runtime-context', form: 'snapshot' }, content: 'cwd ' + i },
      { role: 'user', content: 'cwd ' + i },
      { role: 'user', source: { kind: 'time-context' }, content: 'time ' + i },
      { role: 'tool', content: 'result' },
    ]).flat(),
  )
  let sent
  const proxy = sessionStreamProxy(
    (id) => (id === 'a' ? 'group:1' : ''),
    undefined,
    undefined,
    undefined,
    (req) => {
      sent = req
      return []
    },
  )
  const send = (sessionId, input) => {
    const req = Object.freeze({ sessionId, messages: input })
    proxy(req, () => {
      sent = req
      return []
    })
    return sent.messages
  }
  assert.equal(send('other', messages), messages)
  const compact = send('a', messages)
  assert.deepEqual(
    compact,
    messages.filter((_, i) => i % 4 !== 0 || i === 76),
  )
  assert.equal(send('a', compact), compact)
  assert.equal(messages.length, 80)
})

test('同一群聊，普通机器人的续聊或关键词唤醒降权，直接提及和引用不降权', () => {
  const p = {
    scene: { kind: 'continue' },
    continuing: true,
    hour: 12,
    now: Date.now(),
    rand: () => 0.5,
  }
  assert.ok(decideGroupReply(p).reply)
  assert.ok(!decideGroupReply({ ...p, botSender: true }).reply)
  assert.ok(decideGroupReply({ ...p, botSender: true, rand: () => 0.02 }).reply)
  const direct = { ...p, scene: { kind: 'direct' }, botSender: true }
  assert.ok(!decideGroupReply(direct).reply)
  assert.ok(decideGroupReply({ ...direct, addressed: true }).reply)
})
