import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOneBotV11Spec } from '../../packages/adapters/qq/onebot-v11/src/index.ts'

test('网关没连上：connect 抛错', async () => {
  const spec = createOneBotV11Spec({ call: async () => ({}), isConnected: () => false })
  await assert.rejects(() => spec.connect({}, { platform: 'qq', log: () => {} }), /还没连上/)
  assert.equal(spec.platform, 'qq')
  assert.equal(spec.name, 'QQ（OneBot v11）')
})

test('网关就绪：connect 返回已上线的 bot，disconnect 让它离线', async () => {
  const calls = []
  let connected = true
  const spec = createOneBotV11Spec({
    call: async (action, params) => {
      calls.push({ action, params })
      return { ok: true }
    },
    isConnected: () => connected,
    selfId: '1787850032',
  })

  const bot = await spec.connect({}, { platform: 'qq', log: () => {} })
  assert.equal(bot.status, 'online')
  assert.equal(bot.id, '1787850032')

  await bot.sendMessage('123456', '你好')
  assert.deepEqual(calls.at(-1), {
    action: 'send_group_msg',
    params: { group_id: '123456', message: '你好' },
  })

  await spec.disconnect(bot, {})
  assert.equal(bot.status, 'offline')
  connected = false
})

test('CQ 字符串与数组使用同一元素语义，转义过的 CQ 保持纯文字', async () => {
  const { fromOneBot } = await import('../../packages/adapters/qq/onebot-v11/src/element.ts')
  assert.deepEqual(
    fromOneBot('前&amp;后&#91;CQ:face,id=1&#93;[CQ:at,qq=7][CQ:image,file=a&#44;b]'),
    fromOneBot([
      { type: 'text', data: { text: '前&后[CQ:face,id=1]' } },
      { type: 'at', data: { qq: '7' } },
      { type: 'image', data: { file: 'a,b' } },
    ]),
  )
})

test('按网关实现发送原生表情回应，透传请求保持原参数并受在线状态约束', async () => {
  for (const implementation of ['Lagrange.OneBot', 'NapCat.OneBot', 'LLOneBot']) {
    const calls = []
    const spec = createOneBotV11Spec({
      selfId: '123',
      isConnected: () => true,
      call: async (action, params) => {
        calls.push([action, params])
        return action === 'get_version_info' ? { app_name: implementation } : { echoed: params }
      },
    })
    const bot = await spec.connect({}, { platform: 'qq', log() {} })
    await bot.createReaction('channel-56', '98', '66', 'group')
    const expected = implementation.startsWith('Lagrange')
      ? [
          'set_group_reaction',
          { group_id: 'channel-56', message_id: '98', code: '66', is_add: true },
        ]
      : ['set_msg_emoji_like', { message_id: '98', emoji_id: 66 }]
    assert.deepEqual(calls.at(-1), expected)
    await bot.createReaction('channel-56', '98', '66', 'group')
    assert.equal(calls.filter(([name]) => name === 'get_version_info').length, 1)
    if (implementation.startsWith('Lagrange'))
      await assert.rejects(bot.createReaction('123', '99', '66', 'private'))
    assert.deepEqual(await bot._request('get_status', { custom: 42 }), { echoed: { custom: 42 } })
    await spec.disconnect(bot)
    await assert.rejects(bot._request('get_status'))
  }
})

test('OneBot 不发送黄脸消息段及 CQ 黄脸串，普通文字和图片仍可发送', async () => {
  const calls = []
  const spec = createOneBotV11Spec({
    selfId: '123',
    isConnected: () => true,
    call: async (action, params) => {
      calls.push({ action, params })
      return {}
    },
  })
  const bot = await spec.connect({}, { platform: 'qq', log() {} })
  assert.equal(bot.supports('face'), false)
  assert.equal(bot.supports('reaction'), true)
  calls.length = 0
  for (const face of ['[CQ:face,id=14]', '<face id="14"/>', [{ type: 'face', data: { id: '14' } }]])
    await bot.sendPrivateMessage('42', face)
  assert.equal(calls.length, 0)
  await bot.sendMessage('123', '早[CQ:face,id=14]安')
  assert.equal(calls.at(-1).params.message, '早安')
  await bot.sendMessage('123', [
    { type: 'face', data: { id: '14' } },
    { type: 'image', data: { file: 'pic' } },
  ])
  assert.deepEqual(calls.at(-1).params.message, [{ type: 'image', data: { file: 'pic' } }])
  await spec.disconnect(bot)
})
