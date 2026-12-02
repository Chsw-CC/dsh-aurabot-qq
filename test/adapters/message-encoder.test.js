import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bot, h, MessageEncoder } from '../../src/core/module/public-api.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { parseReply } from '../../src/chat/reply/index.ts'
import { TelegramBot } from '../../packages/adapters/telegram/src/bot.ts'

test('社区编码器收到自定义元素，递归渲染子节点，每条消息独立缓冲', async () => {
  class BadgeEncoder extends MessageEncoder {
    output = ''
    async visit(node) {
      if (node.type === 'text') this.output += node.attrs.content
      else if (node.type === 'demo:badge') this.output += '[' + node.attrs.name + ']'
      else if (node.children) await this.render(node.children)
    }
    flush() { return this.output }
  }
  class BadgeBot extends Bot {
    replyElements = ['demo:badge']
    createMessageEncoder() { return new BadgeEncoder() }
  }
  const bot = wrapAdapterBot(new BadgeBot(), { allowed: () => true, log() {} })
  const body = '<b>左<demo:badge name="蓝"/></b><img src="https://example.org/a"/>右'
  assert.equal(h.parse(body)[0].children[1].type, 'demo:badge')
  const { items } = parseReply('<message>' + body + '</message>', { modelReply: true, replyElements: bot.replyElements })
  assert.deepEqual(await Promise.all([bot.sendMessage('1', items[0].value), bot.sendMessage('2', '单独')]), ['左[蓝]右', '单独'])
})

test('纯文本适配器保留图片两侧的文字，只有图片时跳过发送', async () => {
  const calls = []
  const bot = new TelegramBot('test', { id: 1, first_name: 't' }, async (_method, payload) => {
    calls.push(payload)
    return { message_id: 1, chat: { id: 1 } }
  })
  await bot.sendMessage('1', '前<img src="https://example.org/a"/>后')
  assert.equal((await bot.sendMessage('1', '<img src="https://example.org/a"/>')).skipped, true)
  assert.deepEqual(calls.map(call => call.text), ['前后'])
})

test('OneBot 图文、文件、视频合并为原生消息，戳一戳在两个气泡之间执行', async () => {
  const { OneBotBot } = await import('../../packages/adapters/qq/onebot-v11/src/bot.ts')
  const calls = []
  const bot = new OneBotBot({ isConnected: () => true, call: async (action, params) => {
    calls.push({ action, params })
    return { message_id: calls.length }
  } })
  bot.markOnline()
  const body = '<message>前<img src="file:///a.png"/><file src="file:///a.txt" name="a.txt"/><video src="file:///a.mp4"/><onebot:poke id="45"/>后</message>'
  const [item] = parseReply(body, { modelReply: true, replyElements: bot.replyElements }).items
  await bot.sendMessage('23', item.value)
  assert.deepEqual(calls.map(call => call.action), ['send_group_msg', 'send_poke', 'send_group_msg'])
  assert.deepEqual(calls[0].params.message.map(segment => segment.type), ['text', 'image', 'file', 'video'])
  assert.equal(calls[0].params.message[2].data.file, 'file:///a.txt')
  assert.deepEqual(calls[1].params, { group_id: '23', user_id: 45 })
  assert.equal(calls[2].params.message[0].data.text, '后')
})

test('官方 QQ 和 Telegram 忽略 OneBot 扩展，仍投递相邻文本', async () => {
  const { QQOfficialBot } = await import('../../packages/adapters/qq/qq-official/src/bot.ts')
  const texts = []
  const qq = new QQOfficialBot({ api: { async request(_method, _path, body) { texts.push(body.content); return {} } } })
  qq.markOnline()
  const tg = new TelegramBot('test', { id: 1, first_name: 't' }, async (_method, payload) => {
    texts.push(payload.text)
    return { message_id: 1, chat: { id: 1 } }
  })
  for (const bot of [qq, tg]) {
    await bot.sendPrivateMessage('45', '前<onebot:poke/><poke/>后')
    assert.equal((await bot.sendMessage('23', '<onebot:poke/>')).skipped, true)
  }
  assert.deepEqual(texts, ['前后', '前后'])
})

test('OneBot 网关明确拒绝附件时保留前后文字，超时不重发', async () => {
  const { OneBotBot } = await import('../../packages/adapters/qq/onebot-v11/src/bot.ts')
  const { OneBotError } = await import('../../packages/adapters/qq/onebot-v11/src/client.ts')
  let uncertain = false
  let attempts = 0
  const delivered = [], warnings = []
  const bot = new OneBotBot({ isConnected: () => true, log: { warn: message => warnings.push(message) },
    call: async (action, { message }) => {
      attempts++
      if (message.some(part => part.type === 'file')) {
        throw new OneBotError(action, { retcode: 1, message: 'upload failed' }, { uncertain })
      }
      delivered.push(message.map(segment => segment.data.text).join(''))
      return { message_id: attempts }
    } })
  bot.markOnline()
  const content = '甲<file src="file:///missing.txt"/>乙'
  await bot.sendMessage('23', content)
  assert.deepEqual(delivered, ['甲', '乙'])
  assert.equal(warnings.length, 1)
  const before = attempts
  uncertain = true
  await assert.rejects(bot.sendMessage('23', content), /upload failed/)
  assert.equal(attempts, before + 1)
  assert.deepEqual(delivered, ['甲', '乙'])
})
