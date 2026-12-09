import { dataDir as dataPath } from '../../src/core/store/index.ts'
import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { apply } from '../../packages/app/index.ts'
import { OneBotError } from '../../packages/adapters/qq/onebot-v11/src/client.ts'
import { NATIVE_MEMORY_VIEW } from '../../packages/modules/memory/engine/index.ts'
import { personaScope } from '../../src/persona/personas.ts'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { startMockOneBot } from '../helpers/mock-onebot.js'

const BOT = '20000002',
  OWNER = '10000001',
  CHAT = `private:${OWNER}#qq/adapter-onebot`
const OTHER_CHAT = 'private:10000003#qq/adapter-onebot',
  GROUP = 'group:30000004#qq/adapter-onebot'
const PERSONA = 'dafeiyu',
  OTHER_PERSONA = 'beta-other'

function moduleFixture(dir, id) {
  const path = join(dir, 'modules', id)
  mkdirSync(path, { recursive: true })
  writeFileSync(
    join(path, 'package.json'),
    JSON.stringify({ name: id, type: 'module', main: 'index.mjs', aurabot: { api: 3 } }),
  )
  writeFileSync(
    join(path, 'index.mjs'),
    `export const name = '${id}'
  export function apply(ctx) {
    const events = []
    ctx.on('chat/delivery', event => events.push(event))
    return { ctx, events }
  }`,
  )
}

async function setup(t, { connect = false, safeMode = false } = {}) {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-persona-memory-'))
  const env = { AURABOT_DATA_DIR: root, AURABOT_WORKSPACE: join(root, 'workspace') }
  const before = Object.keys(env).map((key) => [key, process.env[key]])
  Object.assign(process.env, env)
  const fake = createFakeDsh({ brain: async () => '' })
  const mock = connect ? await startMockOneBot({ selfId: BOT }) : null
  t.after(async () => {
    fake.dispose()
    await mock?.close()
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    cleanupDir(root)
  })
  for (const id of ['persona-memory', 'observer-one', 'observer-two']) moduleFixture(root, id)
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({
      enabled: connect,
      setupDone: true,
      safeMode,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: String(OWNER) }],
      persona: { current: PERSONA, dataOwner: PERSONA },
      ext: {
        'adapter-onebot': {
          selfId: BOT,
          httpEnabled: true,
          httpUrl: mock?.httpUrl,
          wsUrl: mock?.wsUrl,
          httpToken: mock?.token,
          wsToken: mock?.token,
        },
      },
      modules: {
        ...Object.fromEntries(
          ['persona-memory', 'observer-one', 'observer-two'].map((id) => [id, { enabled: true }]),
        ),
        'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] },
        bili: { enabled: false },
      },
      memory: { enabled: true, auto: false },
    }),
  )
  const app = apply(fake.ctx)
  await app.ready
  const reconnect = async () => {
    const response = (await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })).json()
    assert.equal(response.ok, true, response.message)
  }
  if (connect) await reconnect()
  return { app, mock, reconnect }
}

test('the host loader offers a read-only page to persona-memory and keeps native memory active', async (t) => {
  const { app } = await setup(t)
  assert.ok(
    app.modules.use('persona-memory'),
    JSON.stringify(app.modules.status().find((row) => row.id === 'persona-memory')),
  )
  const core = app.modules.use('persona-memory').ctx
  const bridge = core.personaMemoryBridge
  assert.equal(bridge.state, 'preview')
  assert.deepEqual(bridge.capabilities, ['native-memory-view', 'confirmed-delivery'])
  for (const name of ['root', 'bind', 'activate', 'clearSessions'])
    assert.ok(!(name in bridge), name)
  assert.equal('core' in core, false)
  assert.equal(core.chat.subagentFor, undefined)
  for (const id of ['observer-one', 'observer-two']) {
    const observer = app.modules.use(id).ctx
    assert.equal('personaMemoryBridge' in observer, false)
    assert.equal(Object.getOwnPropertyDescriptor(observer, 'personaMemoryBridge'), undefined)
    assert.equal('core' in observer, false)
  }

  const native = app.memory
  const first = await native.add({ chatId: CHAT, about: OWNER, text: '主人偏好淡一点的茶' })
  const second = await native.add({ chatId: CHAT, text: '主人今天提到去看了画展' })
  await native.add({ chatId: OTHER_CHAT, text: '隐私：另一段私聊' })
  await native.add({ chatId: GROUP, text: '另一个群' })
  await native.add({ chatId: CHAT, about: '10000003', text: '别人的资料' })
  await native.add({ text: '还没有认领的资料' })
  await native.add({ chatId: CHAT, validUntil: Date.now() - 1000, text: '已经过期的记忆' })
  await native.add({ chatId: `private:${OWNER}#qq/other-bot`, text: '同一主人的另一个机器人' })
  assert.ok(first.id && second.id)
  for (const chatId of [OTHER_CHAT, GROUP, `qq:${CHAT}`, '', '../../memory.sqlite']) {
    assert.throws(() => bridge.readNativeMemory(chatId), /不在记忆预览范围/)
  }
  const page = await bridge.readNativeMemory(CHAT, { limit: 1 })
  const tail = await bridge.readNativeMemory(CHAT, { offset: page.nextOffset })
  assert.deepEqual(
    new Set([...page.items, ...tail.items].map((item) => item.id)),
    new Set([first.id, second.id]),
  )
  assert.deepEqual(Object.keys(page.items[0]), ['id', 'text', 'at'])
  assert.equal(tail.nextOffset, null)
  assert.throws(() => {
    page.items[0].text = '修改'
  }, TypeError)
  assert.equal(app.memory, native)
  assert.ok((await native.list('')).some((row) => row.id === first.id))
  assert.equal(native[NATIVE_MEMORY_VIEW], undefined)
  assert.equal(NATIVE_MEMORY_VIEW in native, false)
  app.modules.stop('memory')
  assert.equal(bridge.readNativeMemory(CHAT), null)
  await app.modules.reload('memory')
  assert.equal((await bridge.readNativeMemory(CHAT)).items.length, 2)
  app.modules.stop('persona-memory')
  assert.equal(core.personaMemoryBridge, undefined)
  assert.deepEqual(bridge.capabilities, [])
  assert.throws(() => bridge.readNativeMemory(CHAT), /实例已停止/)
  assert.equal(app.modules.running('memory'), 'builtin')
})

test('safe mode hides the bridge and keeps the builtin memory provider', async (t) => {
  const { app } = await setup(t, { safeMode: true })
  assert.equal(app.modules.has('persona-memory'), false)
  assert.equal(app.modules.running('memory'), 'builtin')
  assert.equal(typeof app.memory.add, 'function')
})

test(
  'confirmed OneBot sends and successful outbox flushes notify only the active exact-chat instance',
  { timeout: 20_000 },
  async (t) => {
    const { app, mock, reconnect } = await setup(t, { connect: true })
    const target = app.modules.use('persona-memory')
    const bridge = target.ctx.personaMemoryBridge
    const receipts = []
    for (const id of [OTHER_CHAT, GROUP])
      assert.throws(() => bridge.onDelivery(id, () => {}), /不在记忆预览范围/)
    bridge.onDelivery(CHAT, (receipt) => receipts.push(receipt))
    assert.throws(() => bridge.onDelivery(CHAT, () => {}), /已订阅/)

    let failNext = false
    const send = (chatId, text, options) => {
      if (failNext) {
        const bot = app.bots.get('adapter-onebot', 'qq')
        const original = bot.call
        bot.call = function (action, params, opts) {
          if (action !== 'send_private_msg') return original.call(this, action, params, opts)
          bot.call = original
          throw new OneBotError(
            action,
            { message: 'fixture is temporarily disconnected' },
            { transport: true },
          )
        }
        failNext = false
      }
      return app.hub.sendSegments(
        chatId,
        [{ type: 'text', attrs: { content: text } }],
        text,
        options,
      )
    }
    mock.state.sendMessageId = -908
    await send(CHAT, '私聊回执')
    await send(CHAT, '重复的网关编号')
    await send(OTHER_CHAT, '另一位联系人')
    await send(GROUP, '另一个群')
    mock.state.sendMessageId = -901
    await personaScope.run(OTHER_PERSONA, () => send(CHAT, '另一个人格'))
    mock.state.sendMessageId = -902
    await send(CHAT, '敏感回执', { sensitive: true })
    app.modules.emit('chat/delivery', { chatId: CHAT, messageId: 'forged' })
    assert.deepEqual(
      receipts.map((r) => r.messageId),
      ['-908'],
    )
    assert.deepEqual(Object.keys(receipts[0]).sort(), [
      'at',
      'chatId',
      'messageId',
      'originId',
      'platform',
      'status',
    ])
    assert.ok(Object.isFrozen(receipts[0]))

    const queueFile = dataPath('bots', 'qq-adapter-onebot', 'outbox.json')
    for (const messageId of [-908, -909]) {
      mock.state.sendMessageId = messageId
      failNext = true
      const text = `成功补发 ${messageId}`
      assert.equal((await send(CHAT, text)).queued, true)
      const previous = receipts.length
      assert.equal(JSON.parse(readFileSync(queueFile, 'utf8'))[0].chatId, CHAT)
      await reconnect()
      for (let i = 0; i < 80 && JSON.parse(readFileSync(queueFile, 'utf8')).length; i++)
        await wait(50)
      assert.equal(JSON.parse(readFileSync(queueFile, 'utf8')).length, 0)
      assert.equal(
        mock.calls.filter(
          ({ action, params }) =>
            action === 'send_private_msg' && params.message?.[0]?.data?.text === text,
        ).length,
        1,
        text,
      )
      assert.equal(receipts.length, previous + Number(messageId === -909))
    }
    assert.deepEqual(
      receipts.map((r) => r.messageId),
      ['-908', '-909'],
    )
    for (const id of ['persona-memory', 'observer-one', 'observer-two']) {
      assert.deepEqual(app.modules.use(id).events, [])
    }

    failNext = true
    assert.equal((await send(CHAT, '旧实例还没补发')).queued, true)
    app.modules.stop('persona-memory')
    assert.throws(() => bridge.onDelivery(CHAT, () => {}), /实例已停止/)
    await app.modules.reload('persona-memory')
    const next = []
    app.modules
      .use('persona-memory')
      .ctx.personaMemoryBridge.onDelivery(CHAT, (receipt) => next.push(receipt))
    mock.state.sendMessageId = -910
    await reconnect()
    for (let i = 0; i < 80 && JSON.parse(readFileSync(queueFile, 'utf8')).length; i++)
      await wait(50)
    assert.equal(JSON.parse(readFileSync(queueFile, 'utf8')).length, 0)
    assert.deepEqual(next, [])
    await send(CHAT, '新实例发送')
    assert.deepEqual(
      next.map((r) => r.messageId),
      ['-910'],
    )
    const replacement = app.modules.use('persona-memory').ctx
    app.setConfig({ ...app.getConfig(), safeMode: true })
    assert.equal(replacement.personaMemoryBridge, undefined)
    mock.state.sendMessageId = -911
    await send(CHAT, '切到安全模式')
    assert.deepEqual(
      next.map((r) => r.messageId),
      ['-910'],
    )
    assert.deepEqual(
      receipts.map((r) => r.messageId),
      ['-908', '-909'],
    )
  },
)
