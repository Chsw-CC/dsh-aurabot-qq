import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { Bot } from '../../src/core/bot/index.ts'

test('OneBot 只记录网关返回的操作名，调用扩展无需事先枚举', async () => {
  const calls = []
  let actions
  const bot = new OneBotBot({
    isConnected: () => true,
    call: async (action, params) => {
      calls.push([action, params])
      if (action === 'get_supported_actions') return actions
      return { value: 42 }
    },
  })
  bot.markOnline()
  await bot.discoverNativeActions()
  assert.deepEqual(
    calls.map(([action]) => action),
    ['get_supported_actions'],
  )
  assert.equal(bot.protocol, 'onebot')
  assert.equal(bot.nativeActions, undefined)
  actions = []
  await bot.discoverNativeActions()
  assert.deepEqual(bot.nativeActions, [])
  assert.deepEqual(await bot.internal('custom_action', { id: 1 }), { value: 42 })
  assert.deepEqual(calls.at(-1), ['custom_action', { id: 1 }])

  actions = { actions: ['custom_action', null] }
  await bot.discoverNativeActions()
  assert.deepEqual(bot.nativeActions, ['custom_action'])
  let finish
  actions = new Promise((resolve) => {
    finish = resolve
  })
  const previous = bot.discoverNativeActions()
  bot.markOffline()
  bot.markOnline()
  finish(['old_action'])
  await previous
  assert.equal(bot.nativeActions, undefined)
})

function onebot() {
  const calls = []
  const bot = new OneBotBot({
    isConnected: () => true,
    selfId: '10000',
    call: async (action, params) => {
      calls.push({ action, params })
      if (action === 'get_login_info') return { user_id: '10000', nickname: '大肥鱼' }
      if (action === 'get_group_info') return { group_id: '7788', group_name: '摸鱼群' }
      if (action === 'get_group_member_list') {
        return [
          {
            user_id: '20001',
            card: '小学',
            nickname: 'shangxue',
            role: 'owner',
            join_time: 1700000000,
          },
        ]
      }
      if (action === 'get_msg')
        return {
          message_id: '9',
          group_id: '7788',
          user_id: '20001',
          message: [{ type: 'text', data: { text: '在吗' } }],
          time: 1700000001,
        }
      return {}
    },
  })
  bot.markOnline()
  return { bot, calls }
}

test('OneBot：getSelf / getGuild / getChannel 落到对应 action', async () => {
  const { bot, calls } = onebot()

  assert.deepEqual(await bot.getSelf(), {
    id: '10000',
    name: '大肥鱼',
    avatar: 'https://q1.qlogo.cn/g?b=qq&nk=10000&s=100',
    raw: { user_id: '10000', nickname: '大肥鱼' },
  })

  const guild = await bot.getGuild('7788')
  assert.equal(guild.name, '摸鱼群')
  assert.equal(calls.at(-1).action, 'get_group_info')
  assert.equal(calls.at(-1).params.group_id, '7788')

  const channel = await bot.getChannel('7788')
  assert.equal(channel.id, '7788')
  assert.equal(channel.type, 'text')
  assert.equal(channel.guildId, '7788')

  const direct = await bot.getChannel('20001', 'private')
  assert.deepEqual(direct, { id: '20001', type: 'direct' })
})

test('OneBot：getUserList 映射角色与入群时间，getMessage 解析元素树', async () => {
  const { bot } = onebot()

  const [member] = await bot.getUserList('7788')
  assert.equal(member.user.id, '20001')
  assert.equal(member.nick, '小学')
  assert.deepEqual(member.roles, ['owner'])
  assert.equal(member.joinedAt, 1700000000000)

  const message = await bot.getMessage('7788', '9')
  assert.equal(message.id, '9')
  assert.equal(message.userId, '20001')
  assert.equal(message.content, '在吗')
  assert.deepEqual(
    message.elements.map((item) => item.type),
    ['text'],
  )
})

test('包装层：资源 API 原样转发给适配器实例', async () => {
  const { bot } = onebot()
  const wrapped = wrapAdapterBot(bot, { allowed: () => false, log: () => {} })

  assert.equal(wrapped.id, '10000')
  assert.equal(wrapped.status, 'online')
  assert.equal(wrapped.getSelfId(), '10000')
  assert.equal((await wrapped.getGuild('7788')).name, '摸鱼群')
  assert.equal((await wrapped.getChannel('7788')).type, 'text')
})

test('基类：平台没实现的接口抛 UnsupportedApiError，不静默返回空', async () => {
  class Mini extends Bot {
    id = 'mini'
    platform = 'demo'
    selfId = 'mini'
    status = 'online'
    supports() {
      return false
    }
    async sendMessage() {
      return {}
    }
    async sendPrivateMessage() {
      return {}
    }
  }

  const bot = new Mini()
  assert.deepEqual(await bot.getSelf(), { id: 'mini' })
  await assert.rejects(
    bot.deleteReaction('c', 'm', '👍'),
    (error) => error.code === 'UNSUPPORTED_API',
  )
  await assert.rejects(bot.updateMessage('c', 'm', 'x'), (error) =>
    /不支持 updateMessage/.test(error.message),
  )
})

test('OneBot approvals, ban duration, recall and unsupported edit use the current instance', async () => {
  const { bot: raw, calls } = onebot()
  const logs = []
  const bot = wrapAdapterBot(raw, { allowed: () => true, log: (msg) => logs.push(msg) })
  await bot.handleFriendRequest('friend', true)
  await bot.handleGuildRequest('invitation', false, 'reason')
  await bot.handleGuildMemberRequest('application', true)
  await bot.muteGuildMember('g', 'u', 1500)
  await bot.deleteMessage('g', 'm')
  assert.deepEqual(
    calls.map((c) => c.action),
    [
      'set_friend_add_request',
      'set_group_add_request',
      'set_group_add_request',
      'set_group_ban',
      'delete_msg',
    ],
  )
  assert.deepEqual(calls[1].params, {
    flag: 'invitation',
    sub_type: 'invite',
    approve: false,
    reason: 'reason',
  })
  assert.equal(calls[2].params.sub_type, 'add')
  assert.equal(calls[3].params.duration, 2)
  assert.equal(bot.supportsApi('editMessage'), false)
  await assert.rejects(bot.editMessage('g', 'm', 'text'), { code: 'UNSUPPORTED_API' })
  assert.equal(calls.length, 5)
  assert.match(logs.at(-1), /未实现 editMessage/)
})
