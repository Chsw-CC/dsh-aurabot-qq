import test from 'node:test'
import assert from 'node:assert/strict'
import { createMessageFeed } from '../../packages/app/runtime/message-feed.ts'
import { createSendEvents } from '../../src/core/bot/send-events.ts'

const bot = { platform: 'telegram', id: 'demo', selfId: '1' }
const msg = { type: 'group', channelId: '42', userId: '2', messageId: 'a', content: 'hello' }

test('只展示发送成功的消息，忽略模拟、排队、失败、取消和重复回执', async () => {
  const feed = createMessageFeed()
  const deliver = createSendEvents(async () => false, (_, event) => feed.sent(event))
  const send = result => deliver(bot, 'private', '8', [
    { type: 'text', attrs: { content: '你好' } },
  ], async () => result)
  for (const result of [false, { ok: false }, { simulated: true }, { queued: true }, { cancelled: true }, { skipped: true }])
    await send(result)
  assert.equal(feed.read('', 0).rows.length, 0)
  await send([{ id: 'a' }, { id: 'a' }])
  const { rows } = feed.read('', 0)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].outgoing, true)
  assert.equal(rows[0].room, '8')
  assert.equal(rows[0].text, '你好')
})

test('实时消息按账号与会话去重，忽略自身回声，附件不带原始数据', () => {
  const feed = createMessageFeed()
  feed.receive(bot, msg)
  feed.receive(bot, msg)
  feed.receive(bot, { ...msg, userId: '1', messageId: 'b' })
  feed.receive({ ...bot, id: 'other' }, msg)
  feed.receive({ ...bot, platform: 'qq' }, msg)
  feed.receive(bot, { ...msg, type: 'private', userName: '小明' })
  const first = feed.read('', 0)
  assert.equal(first.rows.length, 4)
  assert.equal(first.rows.at(-1).room, '2')
  assert.equal(first.rows.at(-1).name, '小明')
  feed.sent({ bot, type: 'group', target: { id: '42' }, messageId: 'b', elements: [
    { type: 'text', attrs: { content: 'token=abcdefghi' } },
    { type: 'image', attrs: { src: 'data:image/png;base64,aaaa' } },
    { type: 'quote', attrs: {}, children: [{ type: 'text', attrs: { content: 'private' } }] },
  ] })
  const delta = feed.read(first.epoch, first.seq)
  assert.equal(delta.reset, false)
  assert.equal(delta.rows.length, 1)
  assert.equal(delta.rows[0].text, 'token=*** [图片][引用]')
  assert.equal(delta.rows[0].outgoing, true)
  assert.deepEqual(feed.read(first.epoch, delta.seq).rows, [])
})

test('实时消息只保留最近 500 条，游标过期或框架重启后重新同步', () => {
  const feed = createMessageFeed()
  const { epoch } = feed.read('', 0)
  for (let i = 0; i < 501; i++)
    feed.receive(bot, { ...msg, messageId: String(i), content: 'x'.repeat(4096) })
  const latest = feed.read(epoch, 0)
  assert.equal(latest.reset, true)
  assert.equal(latest.rows.length, 500)
  assert.equal(latest.rows[0].seq, 2)
  assert.equal(latest.rows[0].text.length, 1025)
  feed.receive(bot, { ...msg, messageId: '0' })
  assert.equal(feed.read(epoch, 501).rows.length, 1)
  feed.clear()
  const empty = feed.read(epoch, 502)
  assert.equal(empty.reset, true)
  assert.notEqual(empty.epoch, epoch)
  assert.deepEqual(empty.rows, [])
})
