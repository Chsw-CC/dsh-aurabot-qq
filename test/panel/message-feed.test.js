import test from 'node:test'
import assert from 'node:assert/strict'
import { createMessageFeed } from '../../packages/app/runtime/message-feed.ts'
import { createSendEvents } from '../../src/core/bot/send-events.ts'
import { groupMessages, matchingMessages } from '../../client/tabs/system/feed-model.ts'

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

test('沙盒收发不进入平台预览，在线但没有会话的真实机器人仍能展开', () => {
  const feed = createMessageFeed()
  const sandbox = { ...bot, platform: 'sandbox', instanceId: 'adapter-sandbox' }
  feed.receive(sandbox, msg)
  feed.sent({ bot: sandbox, type: 'group', target: { id: '42' }, elements: [
    { type: 'text', attrs: { content: '仅在沙盒中显示' } },
  ] })
  assert.equal(feed.read('', 0).seq, 0)
  const bots = groupMessages([bot, sandbox].map(b => ({ ...b, status: 'online' })), [])
  assert.equal(bots.size, 1)
  assert.equal([...bots.values()][0].rooms.size, 0)
})

test('跨平台、实例、账号与同号群聊、频道、私聊独立，发送回执保留群名', () => {
  const feed = createMessageFeed()
  for (const b of [bot, { ...bot, id: 'other' }, { ...bot, selfId: '5' }, { ...bot, platform: 'qq' }])
    feed.receive(b, { ...msg, channelName: '开发群', memberName: '小明' })
  feed.receive(bot, { ...msg, type: 'private', userId: '42', content: '私信' })
  feed.receive(bot, { ...msg, type: 'channel', content: '频道' })
  feed.sent({ bot, type: 'group', target: { id: '42' }, elements: [
    { type: 'text', attrs: { content: '收到' } },
  ] })
  const bots = groupMessages([{ ...bot, status: 'online', nickname: '中学' }], feed.read('', 0).rows)
  assert.equal(bots.size, 4)
  const [first, ...others] = bots.values()
  assert.equal(first.name, '中学')
  const rooms = [...first.rooms.values()]
  assert.deepEqual(rooms.map(r => r.type), ['private', 'channel', 'group'])
  assert.equal(rooms[2].name, '开发群')
  assert.deepEqual(rooms[2].messages.map(m => m.text), ['hello', '收到'])
  assert.equal(rooms[2].received, 1)
  assert.equal(matchingMessages(rooms[2], '小明').length, 1)
  assert.equal(matchingMessages(rooms[2], '私信').length, 0)
  assert.ok(others.every(b => !b.rooms.has(rooms[2].key)))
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
