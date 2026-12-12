import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'
import { QQOfficialBot } from '../../packages/adapters/qq/qq-official/src/bot.ts'
import { satoriAdapter } from '../../packages/adapters/satori/src/index.ts'
import { createHub } from '../../packages/modules/chat/hub.ts'
import { describeReplyDifferences } from '../../src/chat/reply/format/platform.ts'
import { createSandboxServer } from '../../packages/adapters/sandbox/server.ts'
import { sandboxAdapter } from '../../packages/adapters/sandbox/index.ts'
import { startAdapter } from '../../src/core/bot/adapter/contract.ts'
import { BotRegistry } from '../../src/core/bot/instance/registry.ts'
import { roomKey } from '../../src/core/bot/room.ts'
import { normalize } from '../../src/core/config/index.ts'
import { testDatabase } from '../helpers/database.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { tempV2Dir } from '../helpers/v2-data.js'

async function connectSatori(t, selfId, factory) {
  const platform = 'sandbox'
  const server = createSandboxServer({ storage: await testDatabase(t), port: 0, platform, selfId })
  await server.start()
  const registry = new BotRegistry()
  const connect = () =>
    startAdapter(
      registry,
      factory(server),
      { endpoint: server.url, platform },
      { platform, log() {}, emitMessage() {} },
    )
  let handle = await connect()
  t.after(async () => {
    await handle?.dispose()
    await server.close()
  })
  return {
    get bot() {
      return handle.bot
    },
    disconnect: () => handle.dispose(),
    async reconnect() {
      handle = await connect()
    },
  }
}

test('四个在线实例各自向模型声明扩展，已挂载的会话随连接变化更新', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-reply-prompts-'))
  const original = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(() => {
    if (original === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = original
  })

  const requests = []
  const onebot = new OneBotBot({
    id: 'onebot',
    selfId: '42',
    isConnected: () => true,
    call: async (action, params) => {
      requests.push({ action, params })
      return {}
    },
  })
  const official = new QQOfficialBot({ selfId: '43', api: { request: async () => ({}) } })
  onebot.markOnline()
  official.markOnline()
  const satori = await connectSatori(t, 'external-satori', () => satoriAdapter())
  const sandbox = await connectSatori(t, 'sandbox-bot', (server) =>
    sandboxAdapter(server.prepareMedia),
  )
  const cfg = normalize({
    enabled: true,
    setupDone: true,
    workspaceDir: join(root, 'workspace'),
    stickers: { enabled: false },
    chat: { seedHistory: false },
  })
  const fake = createFakeDsh({ brain: async () => '' })
  t.after(() => fake.dispose())

  async function mount(botOf) {
    const bot = botOf(),
      scope = { platform: bot.platform, botId: bot.id }
    const hub = createHub({ scope, bot: botOf, dsh: fake.ctx, getConfig: () => cfg, log: console })
    t.after(() => hub.dispose())
    const userId = '12345',
      chatId = roomKey({ ...scope, type: 'private', id: userId })
    await hub.pushToSession(
      { chatId, kind: 'private', userId, groupId: '', nickname: '访客' },
      [{ type: 'text', text: '你好' }],
      userId,
    )
    const turn = fake.turns.at(-1)
    if (bot === onebot) {
      for (const modelReply of [false, true]) {
        await hub.deliver(chatId, '<message><onebot:poke id="12345"/></message>', { modelReply })
      }
      assert.deepEqual(
        requests
          .filter((row) => row.action === 'send_poke')
          .map((row) => String(row.params.user_id)),
        ['12345', '12345'],
      )
    }
    const context = fake.agents.get(turn.sessionId).contexts.get('aurabot-context')
    assert.equal(context.text(), turn.ctxText)
    return () => context.text()
  }

  let qqConnection = official
  const pokePrompt = await mount(() => onebot)
  const officialPrompt = await mount(() => qqConnection)
  const satoriPrompt = await mount(() => satori.bot)
  const sandboxPrompt = await mount(() => sandbox.bot)
  const onebotSpecs = Object.values(onebot.replyElements)
  const markdown = sandbox.bot.replyElements['sandbox:markdown']
  for (const spec of [...onebotSpecs, markdown]) {
    for (const [prompt, expected] of [
      [pokePrompt, onebotSpecs.includes(spec)],
      [sandboxPrompt, spec === markdown],
      [satoriPrompt, false],
      [officialPrompt, false],
    ]) {
      assert.equal(prompt().split(spec.example).length - 1, Number(expected), spec.example)
      assert.equal(prompt().includes(spec.description), expected)
    }
  }
  assert.ok(pokePrompt().includes(onebot.replyElements['onebot:poke'].attributes.id))
  assert.ok(sandboxPrompt().includes(markdown.body))
  assert.match(officialPrompt(), /当前会话不支持[^\n]+<file>/)
  assert.doesNotMatch(officialPrompt(), /<img>|local-base64/)

  qqConnection = onebot
  assert.doesNotMatch(
    officialPrompt(),
    /当前会话不支持|onebot:poke/,
    '其他 QQ 实例的能力不能进入原会话',
  )
  const online = sandboxPrompt()
  await sandbox.disconnect()
  assert.doesNotMatch(sandboxPrompt(), /当前会话不支持|sandbox:markdown/)
  await sandbox.reconnect()
  assert.equal(sandboxPrompt(), online, '原先注册给模型的回调在重连后读取新连接')
})

test('标准消息无差异时不注入提示，缺失元素按收件会话类型使用 Satori 名称', () => {
  const bot = {
    status: 'online',
    supports: (cap, type) => type === 'group' || cap === 'text',
  }
  assert.equal(describeReplyDifferences(bot, 'group'), '')
  assert.match(describeReplyDifferences(bot, 'private'), /仅支持纯文本/)
  bot.supports = (cap) => !['image', 'voice', 'forward'].includes(cap)
  const hint = describeReplyDifferences(bot, 'channel')
  assert.match(hint, /<img>、<audio>、<message forward>/)
  assert.doesNotMatch(hint, /<text>|<voice>|<image>|<file>|base64|reaction/)
  bot.supports = () => true
  bot.replyConstraints = '图片仅接受 HTTPS 链接。'
  assert.equal(describeReplyDifferences(bot, 'group'), bot.replyConstraints)
})
