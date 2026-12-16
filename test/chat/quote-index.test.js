import test from 'node:test'
import assert from 'node:assert/strict'
import { testDatabase } from '../helpers/database.js'
import { h } from '../../src/core/message/element/element.ts'
import { createSendEvents, observeChannel } from '../../src/core/bot/send-events.ts'
import { createQuoteHistory } from '../../src/core/pipeline/quotes.ts'
import { createQuoteResolver } from '../../packages/modules/chat/format/quote.ts'
import { sentBackground } from '../../packages/modules/chat/history.ts'

async function setup(t) {
  const db = await testDatabase(t)
  const history = createQuoteHistory(() => '', () => db)
  t.after(() => history.close())
  const bot = {
    platform: 'qq', id: 'onebot', selfId: 'robot',
    getMessage: t.mock.fn(async () => null),
    getMessageList: t.mock.fn(async () => []),
  }
  const deliver = createSendEvents(async (_, e) => {
    if (e.elements[0]?.attrs.content === '原稿') e.elements = [h.text('实际发出')]
    return false
  }, (_, e) => history.sent(e))
  const state = { quotes: new Map() }
  const resolver = createQuoteResolver({
    bot: () => bot, selfId: () => bot.selfId, currentMedia: () => state,
    log: { debug() {} }, historyVisible: () => true,
  })
  const chatId = 'private:alice#qq/onebot'
  const channelId = 'dm-1'
  const receive = (id) => history.receive(bot, {
    type: 'private', channelId, userId: 'alice', elements: [h.quote(id)],
  })
  const info = async (id) => resolver.info(id, { chatId, channelId, quote: await receive(id) })
  const send = (id, body) => deliver(bot, 'private', 'alice', body, async () => ({ id, channelId }))
  return { history, bot, deliver, info, send, receive, chatId, channelId }
}

test('收发共用索引，引用本地完整正文不请求网关，撤回和账号切换隔离', async (t) => {
  const { history, bot, deliver, send, info, chatId, channelId } = await setup(t)
  await history.receive(bot, {
    type: 'private', channelId, userId: 'alice', messageId: 'in', elements: [h.text('入站')],
  })
  await send('out', [h.text('原稿')])
  const result = await info('out')
  assert.equal(result.text, '实际发出')
  assert.equal(result.isBot, true)
  assert.equal((await info('in')).text, '入站')
  assert.equal(bot.getMessage.mock.callCount(), 0)
  assert.equal(bot.getMessageList.mock.callCount(), 0)
  await deliver(bot, 'private', 'alice', [h.text('未送达')], async () => [
    { id: 'fake', queued: true }, { id: 'failed', ok: false }, { id: '0' },
  ])
  assert.deepEqual(history.recentSent(bot, chatId).map(m => m.id), ['out'])
  assert.deepEqual(history.recentSent(bot, 'private:bob#qq/onebot'), [])
  assert.deepEqual(history.recentSent({ ...bot, selfId: 'other' }, chatId), [])
  await history.recall(bot, { type: 'private', channelId, messageId: 'out' })
  await send('out', [h.text('迟到的回执')])
  assert.equal(await info('out'), null)
  assert.deepEqual(history.recentSent(bot, chatId), [])
})

test('本地混合媒体保留类型，引用从历史补全图片，模型背景不携带文件路径', async (t) => {
  const { history, bot, send, info, chatId, channelId } = await setup(t)
  await send('video', [h.text('解析成功'), h.video('file:///local/token.mp4')])
  const text = sentBackground(history.recentSent(bot, chatId), () => '14:00', () => 'BV123')
  assert.match(text, /id="video".*role="bot".*解析成功\[视频\].*BV123/)
  assert.doesNotMatch(text, /local|file:|token/)
  await send('pic', [h.text('标题'), h.image('file:///dir/1.png')])
  bot.getMessageList.mock.mockImplementation(async () => [{
    id: 'pic', channelId, userId: bot.selfId, elements: [h.image('https://example.org/1.png')],
  }])
  assert.equal((await info('pic')).images.length, 1)
  assert.equal(bot.getMessage.mock.callCount(), 1)
  assert.equal(bot.getMessageList.mock.callCount(), 1)
})

test('网关命中后聊天层复用媒体，超时后不会第二次 getMessage', async (t) => {
  const { bot, info, channelId } = await setup(t)
  bot.getMessage.mock.mockImplementationOnce(async () => ({
    id: 'remote', channelId, userId: 'alice', content: '', elements: [h.image('https://example.org/a.png')],
  }))
  assert.equal((await info('remote')).images.length, 1)
  assert.equal(bot.getMessage.mock.callCount(), 1)
  bot.getMessage.mock.mockImplementation(() => new Promise(() => {}))
  bot.getMessageList.mock.mockImplementation(async () => [{
    id: 'slow', channelId, userId: 'alice', content: '历史记录',
  }])
  assert.equal((await info('slow')).text, '历史记录')
  assert.equal(bot.getMessage.mock.callCount(), 2)
  assert.equal(bot.getMessageList.mock.callCount(), 1)
})

test('脱离入站上下文发送到已知群，保留最近六条，群与私聊不串，登录切换的回执无效', async (t) => {
  const { history, bot, deliver } = await setup(t)
  observeChannel(bot, '42', { platform: 'qq', botId: bot.id, type: 'group', id: '42' })
  for (let i = 1; i <= 7; i++)
    await deliver(bot, 'channel', '42', [h.text('群聊' + i)], async () => ({ message_id: i }))
  const list = () => history.recentSent(bot, 'group:42#qq/onebot')
  assert.deepEqual(list().map(row => row.id), ['2', '3', '4', '5', '6', '7'])
  assert.deepEqual(history.recentSent(bot, 'private:42#qq/onebot'), [])
  const quote = await history.receive(bot, {
    type: 'group', channelId: '42', userId: 'alice', elements: [h.quote('7')],
  })
  assert.equal(quote.content, '群聊7')
  assert.equal(bot.getMessage.mock.callCount(), 0)
  await deliver(bot, 'channel', '42', [h.text('旧账号')], async () => {
    bot.selfId = 'changed'
    return { message_id: 8 }
  })
  assert.deepEqual(list(), [])
})

test('无上下文的群聊引用在网关和历史均挂起时有界退出，不跨频道采纳缓存', { timeout: 6000 }, async (t) => {
  const { bot } = await setup(t)
  const state = { quotes: new Map() }
  const resolver = createQuoteResolver({
    bot: () => bot, selfId: () => bot.selfId, currentMedia: () => state,
    log: { debug() {} }, historyVisible: () => true,
  })
  bot.getMessage.mock.mockImplementation(() => new Promise(() => {}))
  bot.getMessageList.mock.mockImplementation(() => new Promise(() => {}))
  const info = await resolver.info('42', {
    chatId: 'group:g#qq/onebot', channelId: 'g',
    quote: { id: '42', channelId: 'wrong', content: '其他群的消息', userId: 'alice' },
  })
  assert.equal(info, null)
  assert.equal(bot.getMessage.mock.callCount(), 1)
  assert.equal(bot.getMessageList.mock.callCount(), 1)
})
