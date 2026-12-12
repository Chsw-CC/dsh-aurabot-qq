import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bot } from '../../src/core/bot/index.ts'
import { AdapterRegistry } from '../../src/core/bot/adapter/registry.ts'
import { BotRegistry } from '../../src/core/bot/instance/registry.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { TelegramBot } from '../../packages/adapters/telegram/src/bot.ts'
import { oneBotNotice } from '../../packages/adapters/qq/onebot-v11/src/notices.ts'
import { Session } from '../../src/core/pipeline/session.ts'

class TextBot extends Bot {
  platform = 'text'
  id = 'first'
  selfId = '123'
  status = 'online'
  sent = []
  supports(type) {
    return type === 'text'
  }
  async sendMessage(room, content) {
    this.sent.push([room, content])
    return { id: String(this.sent.length) }
  }
  async sendPrivateMessage(room, content) {
    return this.sendMessage(room, content)
  }
}

function connect(raw) {
  const errors = []
  const bot = wrapAdapterBot(raw, {
    allowed: () => true,
    log: assert.fail,
    error: (message) => errors.push(message),
  })
  return { bot, errors }
}

test('optional writes log instance and method, reject, never reach the platform', async () => {
  const raw = new TextBot()
  const { bot, errors } = connect(raw)
  for (const method of ['editMessage', 'updateMessage', 'deleteMessage', 'createReaction']) {
    assert.equal(bot.supportsApi(method), false)
    await assert.rejects(bot[method]('room', 'message', 'new'), {
      name: 'UnsupportedApiError',
      code: 'UNSUPPORTED_API',
    })
    assert.match(errors.at(-1), new RegExp('text/first.*' + method))
  }
  assert.equal(errors.length, 4)
  assert.deepEqual(raw.sent, [])
  assert.equal(bot.supportsApi('constructor'), false)
  await assert.rejects(bot.getGuild('room'), { code: 'UNSUPPORTED_API' })
})

test('implemented edits, batch recalls and gateway failures keep their semantics', async () => {
  const raw = new TextBot()
  const calls = []
  raw.updateMessage = async (...args) => {
    calls.push(args)
    return { id: args[1] }
  }
  raw.deleteMessage = async (...args) => {
    calls.push(args)
    if (args[1] === 'bad') throw Error('forbidden')
  }
  const { bot, errors } = connect(raw)
  assert.equal(bot.supportsApi('editMessage'), true)
  await bot.editMessage('r', 'm', 'edited')
  await assert.rejects(bot.deleteMessage('r', ['ok', 'bad', 'later']), /forbidden/)
  assert.deepEqual(calls, [
    ['r', 'm', 'edited'],
    ['r', 'ok'],
    ['r', 'bad'],
  ])
  assert.deepEqual(errors, [])
})

test('adapter-reported missing capability preserves the error and logs exactly once', async () => {
  const raw = new TextBot()
  const failure = Object.assign(new Error('unsupported upstream operation'), {
    code: 'UNSUPPORTED_API',
  })
  raw.deleteMessage = async () => {
    throw failure
  }
  const { bot, errors } = connect(raw)
  await assert.rejects(bot.deleteMessage('r', 'm'), (error) => error === failure)
  assert.deepEqual(errors, ['机器人实例 text/first 未实现 deleteMessage'])
})

test('native operations support a named object method and the existing action form', async () => {
  const raw = new TextBot()
  raw.internal = {
    prefix: 'sent:',
    async 发朋友圈({ text }) {
      return this.prefix + text
    },
  }
  const { bot } = connect(raw)
  assert.equal(await bot.internal.发朋友圈({ text: 'demo' }), 'sent:demo')
  assert.equal(await bot.internal('发朋友圈', { text: 'demo' }), 'sent:demo')
  assert.equal(bot.internal.then, undefined)
  await assert.rejects(bot.internal.unknown({}), { code: 'UNSUPPORTED_API' })
})

test('paginated iteration follows cursors and rejects an upstream cursor loop', async () => {
  const raw = new TextBot()
  raw.getGuildPage = async (next) =>
    next ? { data: [{ id: 'b' }] } : { data: [{ id: 'a' }], next: '2' }
  const { bot } = connect(raw)
  assert.deepEqual(await Array.fromAsync(bot.getGuildIter()), [{ id: 'a' }, { id: 'b' }])
  raw.getGuildPage = async () => ({ data: [], next: 'loop' })
  await assert.rejects(Array.fromAsync(bot.getGuildIter()), /游标/)
})

test('login creation, disconnect, profile update, removal and rebind are scoped to each instance', async () => {
  const seen = []
  const registry = new AdapterRegistry({
    bots: new BotRegistry(),
    log: assert.fail,
    onLogin: (type, bot, login) => seen.push([bot.id, type, login.status]),
  })
  const start = async (id) => {
    let runtime
    const raw = new TextBot()
    raw.id = id
    const handle = await registry.start({
      platform: 'text',
      connect: async (_, rt) => {
        runtime = rt
        return raw
      },
    })
    return { raw, runtime, handle }
  }
  const a = await start('a')
  const b = await start('b')
  a.raw.status = 'offline'
  a.runtime.statusChanged()
  a.runtime.statusChanged()
  a.runtime.emitEvent('login-removed', {})
  a.runtime.emitEvent('login-removed', {})
  a.raw.status = 'online'
  a.runtime.emitEvent('login-added', {})
  await a.handle.dispose()
  a.runtime.emitEvent('login-updated', {})
  await b.handle.dispose()
  assert.deepEqual(seen, [
    ['a', 'login-added', 1],
    ['b', 'login-added', 1],
    ['a', 'login-updated', 0],
    ['a', 'login-removed', 0],
    ['a', 'login-added', 1],
    ['a', 'login-removed', 0],
    ['b', 'login-removed', 0],
  ])
})

test('login profiles are synchronous and a pending request cannot overwrite an updated login', async () => {
  const registry = new AdapterRegistry({ bots: new BotRegistry(), log: assert.fail })
  const raw = new TextBot()
  let runtime,
    resolveProfile,
    reads = 0
  raw.getSelf = () => {
    reads++
    return new Promise((resolve) => {
      resolveProfile = resolve
    })
  }
  const { bot, dispose } = await registry.start({
    platform: 'text',
    async connect(_, rt) {
      runtime = rt
      return raw
    },
  })
  const login = (user) =>
    runtime.emitEvent('login-updated', { login: { user, platform: 'text', status: 1 } })
  assert.equal(bot.user.id, raw.selfId)
  assert.equal(bot.name, undefined)
  login({ id: '123', name: 'New', nick: 'nickname', avatar: 'pic', isBot: true })
  assert.equal(bot.user.name, 'New')
  assert.equal(bot.nick, 'nickname')
  resolveProfile({ id: '123', name: 'Old' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(bot.name, 'New')
  assert.equal(reads, 1)
  raw.selfId = '456'
  assert.deepEqual(bot.user, { id: '456' })
  login({ id: '123', name: 'Wrong account' })
  assert.equal(bot.name, undefined)
  const refresh = bot.getSelf()
  resolveProfile({ id: '456', name: 'Second account' })
  await refresh
  assert.equal(bot.name, 'Second account')
  await dispose()
})

test('session exposes structured input and cancels queued messages only in the same conversation', async () => {
  const raw = new TextBot()
  const { bot } = connect(raw)
  const make = (channelId) =>
    new Session({
      bot,
      channelId,
      type: 'group',
      userId: 'u',
      userName: 'Alice',
      eventId: 'event',
      messageId: 'msg',
      content: 'hello',
      guildId: 'g',
      channelName: 'room',
    })
  const a = make('a')
  assert.equal(a.selfId, '123')
  assert.equal(a.event.id, 'event')
  assert.equal(a.id, 'msg')
  assert.equal(a.event.user.name, 'Alice')
  assert.equal(a.event.channel.name, 'room')
  assert.equal(a.event.message.id, a.id)
  const first = a.sendQueued('first', 60000)
  const dropped = make('a').sendQueued('drop')
  const other = make('b').sendQueued('other')
  await first
  a.cancelQueued()
  await Promise.all([other, a.sendQueued('last')])
  assert.deepEqual(await dropped, [])
  assert.deepEqual(raw.sent, [
    ['a', 'first'],
    ['b', 'other'],
    ['a', 'last'],
  ])
})

test('Telegram translates standard edit and recall into native methods', async () => {
  const requests = []
  const raw = new TelegramBot('instance', { id: 7 }, async (action, params) => {
    requests.push({ action, params })
    return { message_id: 12, text: params.text }
  })
  const { bot } = connect(raw)
  await bot.editMessage('-8', '12', '改好了')
  await bot.deleteMessage('-8', '12')
  assert.deepEqual(requests, [
    {
      action: 'editMessageText',
      params: { chat_id: '-8', message_id: 12, text: '改好了', entities: [] },
    },
    { action: 'deleteMessage', params: { chat_id: '-8', message_id: 12 } },
  ])
})

test('OneBot friend-added is separate from the request and identifies the private channel', () => {
  const event = oneBotNotice({ post_type: 'notice', notice_type: 'friend_add', user_id: 123 }, 17)
  assert.equal(event.type, 'friend-added')
  assert.equal(event.sn, 17)
  assert.deepEqual(event.channel, { id: '123', type: 1 })
})

test('placeholders from an independently loaded copy of the SDK are not capabilities', async () => {
  const { Bot: SdkBot } = await import('../../src/core/bot/index.ts?sdk-copy')
  class ExternalBot extends SdkBot {
    id = 'external'
    platform = 'external'
    selfId = '123'
    status = 'online'
    supports() {
      return false
    }
    async sendMessage() {}
    async sendPrivateMessage() {}
  }
  const { bot, errors } = connect(new ExternalBot())
  assert.equal(bot.supportsApi('internal'), false)
  assert.equal(bot.supportsApi('deleteMessage'), false)
  await assert.rejects(bot.deleteMessage('r', 'm'), { code: 'UNSUPPORTED_API' })
  assert.equal(errors.length, 1)
})

test('OneBot 资料点赞投递独立 like 事件，群表情回应和发给别人的赞不触发', async () => {
  const { platformNotice } = await import('../../src/core/pipeline/notice.ts')
  const payload = {
    post_type: 'notice',
    notice_type: 'notify',
    sub_type: 'profile_like',
    self_id: 12345,
    operator_id: 34567,
    times: 2,
  }
  const ev = oneBotNotice(payload, 9)
  const row = platformNotice(ev.type, ev, { id: 'one', platform: 'qq', selfId: '12345' })
  assert.equal(row.event, 'like')
  assert.equal(row.type, 'private')
  assert.equal(row.userId, '34567')
  assert.equal(row.data.targetId, '12345')
  assert.equal(oneBotNotice({ ...payload, target_id: 88888 }, 10), undefined)
  assert.equal(oneBotNotice({ ...payload, notice_type: 'group_msg_emoji_like' }, 11), undefined)
})
