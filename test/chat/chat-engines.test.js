import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createChatEngines } from '../../packages/app/runtime/chat-engine.ts'
import { createChatFacade } from '../../src/core/module/context/chat-facade.ts'
import { roomKey } from '../../src/core/bot/room.ts'

test('尚未接入机器人时，人物墙可以查询空的聊天历史', () => {
  const engines = createChatEngines({
    registry: { list: () => [] },
    create: () => assert.fail(),
    log: { info() {} },
  })
  const hub = Object.defineProperties({}, Object.getOwnPropertyDescriptors(engines.router))
  const facade = createChatFacade({ hub })
  assert.deepEqual(facade.chatLogDays(), [])
  assert.deepEqual(facade.chatLogOf('2026-11-28'), [])
  assert.equal(facade.chatLogRevision(), 0)
})

test('插件的会话时间线排除已撤回消息及其他机器人的流水', () => {
  const target = { platform: 'matrix', botId: 'home', type: 'private', id: 'alex' }
  const room = roomKey(target)
  const rows = [
    { chatId: room, text: '可见' },
    { chatId: room, text: '撤回', forgottenAt: 1 },
    { chatId: roomKey({ ...target, botId: 'work' }), text: '另一账号' },
  ]
  const bot = { platform: 'matrix', id: 'home' }
  const engine = createChatEngines({
    registry: { get: () => bot },
    log: { info() {} },
    create: () => ({
      chatLogOf: () => rows.splice(0),
      turnRunning: () => false,
      chatLogRevision: () => 0,
      roomArrival: () => 7,
    }),
  })
  const timeline = engine.timeline.read(target, 'bot', 'persona')
  assert.equal(timeline.arrival, 7)
  assert.deepEqual(timeline.messages.map((row) => row.text), ['可见'])
})

test('插件创建后接入和移除引擎，聊天状态和本轮发起人随宿主更新', () => {
  const core = {}
  const chat = createChatFacade(core)
  assert.equal(chat.available, false)
  assert.deepEqual(chat.turnSenders('s'), [])
  core.hub = {
    lastOwnerChatAt: 5,
    lastBotToOwner: { at: 9, text: '收到' },
    turnSenders: () => ['a'],
    speakersOf: () => ['a', 'b'],
  }
  assert.equal(chat.available, true)
  assert.deepEqual(chat.turnSenders('s'), ['a'])
  assert.deepEqual(chat.speakersOf('s'), ['a', 'b'])
  assert.equal(chat.lastOwnerChatAt, 5)
  assert.equal(chat.lastBotToOwner.text, '收到')
  core.hub = undefined
  assert.equal(chat.available, false)
  assert.equal(chat.lastOwnerChatAt, 0)
  assert.deepEqual(chat.speakersOf('s'), [])
})

test('每个机器人一个对话引擎，按房间键和会话路由', () => {
  const qq = { platform: 'qq', id: 'adapter-onebot', selfId: '1', status: 'online' }
  const tg = { platform: 'telegram', id: 'work', selfId: 'tg-bot', status: 'online' }
  const bots = [qq, tg]
  const made = []
  const create = (bot, scope) => {
    const calls = []
    const hub = {
      bot,
      scope,
      calls,
      sendText: (chatId, text) => {
        calls.push(['send', chatId, text])
        return true
      },
      onMessage: (session) => calls.push(['in', session.userId]),
      chatOfSession: (id) => (id === `${bot().platform}-s` ? 'x' : ''),
      turnSendersAllOwner: (id) => {
        calls.push(['owner', id])
        return scope.platform === 'qq'
      },
      onSessionEvent: () => calls.push(['event']),
      busy: () => false,
      dispose: () => calls.push(['dispose']),
    }
    made.push(hub)
    return hub
  }
  const engines = createChatEngines({
    registry: {
      get: (id, platform) => bots.find((b) => b.id === id && b.platform === platform),
      list: () => bots,
    },
    create,
    log: { info() {} },
  })
  const hub = engines.router
  const qqRoom = roomKey({ platform: 'qq', botId: qq.id, type: 'private', id: '42' })
  hub.sendText(qqRoom, 'hi')
  assert.equal(hub.sendText('private:42', 'legacy'), undefined)
  const tgRoom = roomKey({ platform: 'telegram', botId: 'work', type: 'private', id: '7' })
  assert.equal(tgRoom, 'private:7#telegram/work')
  hub.sendText(tgRoom, 'yo')
  hub.onMessage({ bot: tg, userId: '7' })
  assert.equal(made.length, 2)
  assert.deepEqual(made[0].scope, { platform: 'qq', botId: qq.id })
  assert.deepEqual(made[0].calls, [['send', qqRoom, 'hi']])
  assert.deepEqual(made[1].calls, [
    ['send', tgRoom, 'yo'],
    ['in', '7'],
  ])
  assert.equal(hub.turnSendersAllOwner('telegram-s'), false)
  assert.equal(hub.turnSendersAllOwner('qq-s'), true)
  hub.onSessionEvent({ id: 'z' }, {})
  assert.equal(
    made.every((h) => h.calls.some((c) => c[0] === 'event')),
    true,
  )
  hub.dispose()
  assert.equal(
    made.every((h) => h.calls.some((c) => c[0] === 'dispose')),
    true,
  )
})
