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
    flush() {
      return this.output
    }
  }
  class BadgeBot extends Bot {
    replyElements = {
      'demo:badge': {
        description: '显示一个带名称的徽章。',
        attributes: { name: '必填，徽章的显示名称。' },
        example: '<message><demo:badge name="蓝"/></message>',
      },
    }
    createMessageEncoder() {
      return new BadgeEncoder()
    }
  }
  const bot = wrapAdapterBot(new BadgeBot(), { allowed: () => true, log() {} })
  const body = '<b>左<demo:badge name="蓝"/></b><img src="https://example.org/a"/>右'
  assert.equal(h.parse(body)[0].children[1].type, 'demo:badge')
  const { items } = parseReply('<message>' + body + '</message>', {
    modelReply: true,
    replyElements: bot.replyElements,
  })
  assert.deepEqual(
    await Promise.all([bot.sendMessage('1', items[0].value), bot.sendMessage('2', '单独')]),
    ['左[蓝]右', '单独'],
  )
})

test('Telegram 图文保留顺序，单图通过 sendPhoto 发送', async () => {
  const calls = []
  const bot = new TelegramBot('test', { id: 1, first_name: 't' }, async (method, payload) => {
    calls.push([method, payload instanceof FormData ? Object.fromEntries(payload) : payload])
    return { message_id: 1, chat: { id: 1 } }
  })
  await bot.sendMessage('1', '前<img src="https://example.org/a"/>后')
  assert.equal((await bot.sendMessage('1', '<img src="https://example.org/a"/>')).id, '1')
  assert.deepEqual(
    calls.map(([method, p]) => [method, p.caption || p.text, p.photo]),
    [
      ['sendPhoto', '前', 'https://example.org/a'],
      ['sendMessage', '后', undefined],
      ['sendPhoto', undefined, 'https://example.org/a'],
    ],
  )
})

test('OneBot 图文、文件、视频合并为原生消息，戳一戳在两个气泡之间执行', async () => {
  const { OneBotBot } = await import('../../packages/adapters/qq/onebot-v11/src/bot.ts')
  const calls = []
  const bot = new OneBotBot({
    isConnected: () => true,
    call: async (action, params) => {
      calls.push({ action, params })
      return { message_id: calls.length }
    },
  })
  bot.markOnline()
  const body =
    '<message>前<img src="file:///a.png"/><file src="file:///a.txt" name="a.txt"/><video src="file:///a.mp4"/><onebot:poke id="45"/>后</message>'
  const [item] = parseReply(body, { modelReply: true, replyElements: bot.replyElements }).items
  await bot.sendMessage('23', item.value, { sourceUserId: '67' })
  assert.deepEqual(
    calls.map((call) => call.action),
    ['send_group_msg', 'send_poke', 'send_group_msg'],
  )
  assert.deepEqual(
    calls[0].params.message.map((segment) => segment.type),
    ['text', 'image', 'file', 'video'],
  )
  assert.equal(calls[0].params.message[2].data.file, 'file:///a.txt')
  assert.deepEqual(calls[1].params, { group_id: '23', user_id: 45 })
  assert.equal(calls[2].params.message[0].data.text, '后')
})

test('OneBot 两个声明示例经模型和工具解析后戳当前对方，群内省略 id 时戳发言人', async () => {
  const { OneBotBot } = await import('../../packages/adapters/qq/onebot-v11/src/bot.ts')
  const calls = []
  const bot = new OneBotBot({
    isConnected: () => true,
    call: async (action, params) => {
      calls.push({ action, params })
    },
  })
  bot.markOnline()
  assert.deepEqual(Object.keys(bot.replyElements).sort(), ['onebot:poke', 'poke'])
  for (const spec of Object.values(bot.replyElements)) {
    for (const modelReply of [true, false]) {
      const { items } = parseReply(spec.example, { modelReply, replyElements: bot.replyElements })
      assert.equal(items.length, 1)
      assert.equal(items[0].kind, 'elements')
      await bot.sendPrivateMessage('45', items[0].value)
      await bot.sendMessage('23', items[0].value, { sourceUserId: '67' })
    }
  }
  assert.deepEqual(
    calls,
    Array.from({ length: 4 }, () => [
      { action: 'send_poke', params: { user_id: 45 } },
      { action: 'send_poke', params: { group_id: '23', user_id: 67 } },
    ]).flat(),
  )
})

test('OneBot 的内部分享卡片对象可以编码，模型回复只使用该实例声明的专属元素', async () => {
  const { OneBotBot } = await import('../../packages/adapters/qq/onebot-v11/src/bot.ts')
  const calls = []
  const bot = new OneBotBot({
    isConnected: () => true,
    call: async (action, params) => {
      calls.push({ action, params })
    },
  })
  bot.markOnline()
  const data = { data: JSON.stringify({ app: 'test' }) }
  await bot.sendMessage('23', h('qq:card', { type: 'json', data }))
  assert.deepEqual(calls[0].params.message, [{ type: 'json', data }])
  for (const type of ['qq:card', 'qq:json', 'qq:share']) {
    const reply = '<message>左<' + type + ' type="json" data="{}"/>右</message>'
    const { items } = parseReply(reply, { modelReply: true, replyElements: bot.replyElements })
    assert.deepEqual(items, [{ kind: 'text', value: '左右' }])
  }
})

test('官方 QQ 和 Telegram 忽略 OneBot 扩展，仍投递相邻文本', async () => {
  const { QQOfficialBot } = await import('../../packages/adapters/qq/qq-official/src/bot.ts')
  const texts = []
  const qq = new QQOfficialBot({
    api: {
      async request(method, path, body) {
        assert.equal(method, 'POST')
        assert.equal(path, '/v2/users/45/messages')
        assert.deepEqual(body, { msg_type: 0, content: '前后' })
        texts.push(body.content)
        return {}
      },
    },
  })
  qq.markOnline()
  const tg = new TelegramBot('test', { id: 1, first_name: 't' }, async (_method, payload) => {
    texts.push(payload.text)
    return { message_id: 1, chat: { id: 1 } }
  })
  for (const bot of [qq, tg]) {
    assert.equal(bot.replyElements?.['onebot:poke'], undefined)
    assert.equal(bot.replyElements?.poke, undefined)
    const { items } = parseReply('<message>前<onebot:poke id="67"/><poke/>后</message>', {
      modelReply: true,
      replyElements: bot.replyElements,
    })
    assert.deepEqual(items, [{ kind: 'text', value: '前后' }])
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
  const delivered = [],
    warnings = []
  const bot = new OneBotBot({
    isConnected: () => true,
    log: { warn: (message) => warnings.push(message) },
    call: async (action, { message }) => {
      attempts++
      if (message.some((part) => part.type === 'file')) {
        throw new OneBotError(action, { retcode: 1, message: 'upload failed' }, { uncertain })
      }
      delivered.push(message.map((segment) => segment.data.text).join(''))
      return { message_id: attempts }
    },
  })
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
