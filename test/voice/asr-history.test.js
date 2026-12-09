import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../packages/modules/voice/index.ts'

function setup(t) {
  const routes = new Map()
  const calls = []
  const voice = { type: 'voice', attrs: { src: 'opaque-file' }, children: [] }
  const user = '@alice:example.org'
  const bots = ['home', 'work'].map((id) => ({
    id,
    platform: 'matrix',
    selfId: id,
    status: 'online',
    async getMessageList(uid, query) {
      calls.push(['history', id, uid, query.channelType])
      return [
        { id: 'new', createdAt: 30, userId: uid, elements: [voice] },
        { id: 'other', createdAt: 50, userId: 'bob', elements: [voice] },
        { id: 'group', createdAt: 60, userId: uid, channelType: 'group', elements: [voice] },
        { id: 'old', createdAt: 10, userId: uid, elements: [voice] },
      ]
    },
  }))
  const asr = {
    active: () => true,
    resolve: (platform, bot, element, message) => {
      calls.push(['resolve', platform, bot, element.attrs.src, message])
      return element
    },
    recognize: async (_input, local, current) => {
      assert.equal(local, true)
      assert.equal(current(), true)
      return { text: '听清了' }
    },
  }
  const owners = [{ platform: 'matrix', userId: user }]
  apply(
    {
      root: { config: { owners }, read: () => ({ owners }) },
      bots: {
        list: () => bots,
        get: (id, platform) => bots.find((b) => b.id === id && b.platform === platform),
      },
      get: (key) => (key === 'asr' ? asr : null),
      server: {
        body: async (body) => body,
        get() {},
        post: (path, handler) => routes.set(path, handler),
      },
      on: (event, cleanup) => {
        if (event === 'dispose') t.after(cleanup)
      },
      setInterval() {},
      provide() {},
    },
    {},
  )
  return { call: routes.get('/voice/asr-last'), calls, user, bots, asr, owners }
}

test('最近语音使用选中的机器人、原始用户 ID 和最新语音的消息 ID', async (t) => {
  const { call, calls, user, owners } = setup(t)
  assert.equal((await call({ userId: user })).ok, false)
  assert.equal((await call({ botId: 'work', userId: user })).ok, false)
  assert.equal((await call({ platform: 'matrix', botId: 'missing', userId: user })).ok, false)
  assert.deepEqual(calls, [])

  const request = { platform: 'matrix', botId: 'work', userId: user }
  assert.equal((await call(request)).heard, '听清了')
  assert.deepEqual(calls.splice(0), [
    ['history', 'work', user, 'private'],
    ['resolve', 'matrix', 'work', 'opaque-file', 'new'],
  ])

  owners[0].botId = 'home'
  assert.equal((await call({})).heard, '听清了')
  assert.equal(calls[0][1], 'home')
  assert.equal((await call({ ...request, userId: '00000000123456789012345' })).heard, '听清了')
  assert.equal(calls[2][2], '00000000123456789012345')
})

test('读取或识别期间切换登录账号会丢弃旧结果', async (t) => {
  const { call, calls, bots, user, asr } = setup(t)
  const bot = bots[1]
  const request = { platform: bot.platform, botId: bot.id, userId: user }
  const read = bot.getMessageList.bind(bot)
  bot.getMessageList = async (...args) => {
    const history = await read(...args)
    bot.selfId = 'replaced'
    return history
  }
  assert.equal((await call(request)).ok, false)
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['history'],
  )
  bot.getMessageList = read
  asr.recognize = async (_, __, current) => {
    bot.status = 'offline'
    assert.equal(current(), false)
    return { text: '旧结果' }
  }
  const result = await call(request)
  assert.equal(result.ok, false)
  assert.equal(result.heard, undefined)
})
