import test from 'node:test'
import assert from 'node:assert/strict'
import { h } from '../../src/core/message/element/element.ts'
import { parseInbound } from '../../packages/modules/chat/events/parse.ts'
import { createQuoteResolver } from '../../packages/modules/chat/format/quote.ts'
import { promptMessage, promptQuote } from '../../packages/modules/chat/format/prompt-message.ts'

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
  const xml = promptMessage({mid:msg.messageId, uid:msg.userId, nick:msg.nickname, t:1796043600000},
    msg.body, promptQuote(msg.replyId, quote))
  assert.match(xml, /<quote id="old"[^>]*><author id="robot" name="机器人" aura:self="true"\/>在追剧呢<\/quote>/)
  assert.match(xml, /name="A&amp;B"/)
  assert.match(xml, /<at id="robot"\/>我的意思是<br\/>你在看什么剧？&lt;\/message&gt;<\/message>$/)
})
