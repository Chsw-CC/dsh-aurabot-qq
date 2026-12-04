import test from 'node:test'
import assert from 'node:assert/strict'
import { h } from '../../src/core/message/element/element.ts'
import { parseInbound } from '../../packages/modules/chat/events/parse.ts'
import { createQuoteResolver } from '../../packages/modules/chat/format/quote.ts'
import { promptMessage, promptQuote } from '../../packages/modules/chat/format/prompt-message.ts'

test('主动分享的回执可在平台历史缺失时补回来源，撤回、清除或其他账号的引用不会补回', async () => {
  const chatId = 'private:admin#sandbox/test'
  const bot = { platform:'sandbox', id:'test', selfId:'me', getMessage: async () => null, getMessageList: async () => [] }
  const state = { quotes:new Map() }
  let visible = true
  const resolver = createQuoteResolver({
    bot:() => bot, selfId:() => 'me', currentMedia:() => state, log:{ debug() {} },
    historyVisible:() => visible,
    quoteSource:({ target, selfId, messageId }) => {
      assert.deepEqual(target, { type:'private', id:'admin', platform:'sandbox', botId:'test' })
      assert.equal(selfId, 'me')
      return messageId === 'sent' ? { text:'BV123\n精选评论：看到了', at:1796040000000 } : undefined
    },
  })
  const quote = await resolver.info('sent', { chatId })
  assert.equal(quote.isBot, true)
  assert.match(promptQuote('sent', quote), /> BV123\n> 精选评论：看到了$/)
  visible = false
  assert.equal(await resolver.info('sent', { chatId }), null)
  visible = true
  assert.equal(await resolver.info('sent', { chatId, quote:{ id:'sent', deletedAt:1 } }), null)
  assert.equal(await resolver.info('sent', { chatId:'private:admin#sandbox/other' }), null)
  state.quotes.clear()
  bot.getMessage = async () => ({ id:'sent', channelId:'dm-admin', userId:'someone', content:'用户消息' })
  assert.doesNotMatch(promptQuote('sent', await resolver.info('sent', { chatId, channelId:'dm-admin' })), /BV123/)
})

test('被引用的文件和视频保留标题，图片作为视觉附件另行读取', async () => {
  const elements = [h('file', { title:'攻略.pdf' }), h('video', { title:'片段.mp4' }),
    h('image', { url:'data:image/png;base64,YQ==' })]
  const bot = { platform:'sandbox', id:'test', selfId:'me', getMessage:async () => ({ id:'m', userId:'alice', elements }) }
  const media = { quotes:new Map() }
  const resolver = createQuoteResolver({ bot:() => bot, currentMedia:() => media, selfId:() => 'me',
    historyVisible:() => true, log:{ debug() {} }, imagesOf:async ({ images }) => {
      assert.deepEqual(images, [elements[2]])
      return [{ data:'YQ==', mediaType:'image/png' }]
    } })
  const quote = await resolver.info('m', { chatId:'private:alice#sandbox/test' })
  assert.match(quote.text, /\[文件 攻略.pdf\]\[视频 片段.mp4\]\[图片\]/)
  assert.equal((await resolver.images(quote))[0].type, 'image')
})

test('Satori 私聊从真实频道取引用，保留作者、原话、提及和换行', async () => {
  const bot = { platform: 'sandbox', id: 'adapter', selfId: 'robot',
    async getMessage(channelId, id) {
      assert.equal(channelId, 'direct-room')
      return { id, channelId, userId:'robot', userName:'机器人', createdAt: 1796040000000,
        elements: [h.text('在追剧呢')] }
    } }
  const msg = parseInbound({type:'private', bot, userId:'alice', channelId:'direct-room', userName:'A&B', messageId:'new',
    elements:[h.quote('old'), h.at('robot'), h.text('我的意思是'), h('br'), h.text('你在看什么剧？</message>')]})
  const account = {quotes:new Map()}
  const resolver = createQuoteResolver({currentMedia:() => account, bot:() => bot, selfId:() => bot.selfId,
    log:{debug() {}}, historyVisible:() => true})
  const quote = await resolver.info(msg.replyId, msg)
  const prompt = promptMessage({mid:msg.messageId, uid:msg.userId, nick:msg.nickname, t:1796043600000},
    msg.body, promptQuote(msg.replyId, quote))
  assert.match(prompt, /^> [^\n]*\d\d:\d\d 机器人本人·机器人\(robot\)：在追剧呢\n/)
  assert.match(prompt, /用户·A&B\(alice\)：@robot 我的意思是\n你在看什么剧？<\/message>$/)
  assert.match(prompt, /\{"messageId":"new"\} /)
  assert.doesNotMatch(promptMessage({ mid: '0' }, [h.text('无编号')]), /messageId/)
  assert.equal(promptQuote('missing', null), '> [引用消息 missing]')
  assert.equal(promptQuote('q', {ok:true, who:'甲', text:'第一行\n第二行'}), '> 用户·甲：第一行\n> 第二行')
})
