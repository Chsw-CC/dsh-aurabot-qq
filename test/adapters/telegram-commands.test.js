import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../../packages/adapters/telegram/src/plugin.ts'
import { commandShortcuts } from '../../packages/adapters/telegram/src/commands.ts'
import { inbound } from '../../packages/adapters/telegram/src/message.ts'
import { toText } from '../../src/core/message/element/element.ts'

test('Telegram menu follows command registration, scope and removal; selected shortcuts retain arguments', async (t) => {
  const calls = [],
    self = { id: 1, username: 'TestBot' }
  const catalog = [
    { name: 'ping', description: '检查在线状态' },
    { name: '反馈', module: 'owner/tell-owner', description: '提交反馈', type: 'private' },
    { name: '群设置', aliases: ['settings'], type: 'group' },
    { name: 'only-qq', platform: 'qq' },
  ]
  const lifetime = new AbortController()
  t.after(() => lifetime.abort())
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/getMe')) return Response.json({ ok: true, result: self })
    if (url.endsWith('/getUpdates'))
      return new Promise((_, reject) =>
        options.signal.addEventListener('abort', () => reject(Error('stopped')), { once: true }),
      )
    assert.ok(url.endsWith('/setMyCommands'))
    calls.push(JSON.parse(options.body))
    return Response.json({ ok: true, result: true })
  })
  let sync, bot
  await apply(
    {
      instanceId: 'test',
      on() {},
      logger: { warn: assert.fail },
      commands(session) {
        return catalog.filter(
          (cmd) =>
            !session ||
            ((!cmd.type || session.type === cmd.type) &&
              (!cmd.platform || session.platform === cmd.platform)),
        )
      },
      setInterval(fn) {
        sync = fn
        return () => {}
      },
      async adapter(spec) {
        bot = await spec.connect({}, { signal: lifetime.signal })
        return { bot }
      },
    },
    { token: '1:test', endpoint: 'https://example.test', slash: true },
  )
  for (let i = 0; i < 30 && calls.length < 9; i++) await delay(5)
  const names = (type, lang) =>
    calls
      .findLast((c) => c.scope.type === type && c.language_code === lang)
      .commands.map((c) => c.command)
  assert.deepEqual(names('default'), ['ping'])
  assert.deepEqual(names('all_private_chats', 'zh'), ['ping', 'tell_owner'])
  assert.deepEqual(names('all_group_chats', 'en'), ['ping', 'settings'])
  const message = (text) =>
    inbound(
      {
        message_id: 1,
        date: 1,
        text,
        entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }],
        from: { id: 2 },
        chat: { id: -1, type: 'group' },
      },
      1,
      self,
      undefined,
      (name) => bot.commandName(name),
    )
  assert.equal(toText(message('/settings@TestBot 参数').elements), '/群设置 参数')
  assert.equal(toText(message('/tell_owner 正文').elements), '/反馈 正文')
  assert.equal(message('/settings@OtherBot'), undefined)
  await sync()
  assert.equal(calls.length, 9)
  catalog.splice(1, 1)
  await sync()
  assert.deepEqual(names('all_private_chats', 'zh'), ['ping'])
  assert.equal(calls.length, 12)
})

test('generated Telegram shortcuts never shadow an existing command or alias', () => {
  const commands = [
    { name: 'docs', aliases: ['tell_owner'] },
    { name: '反馈', module: 'mod/tell-owner' },
  ]
  const map = commandShortcuts(commands)
  assert.equal(map.has('tell_owner'), false)
  assert.deepEqual(map, commandShortcuts([...commands].reverse()))
  assert.match([...map.keys()][1], /^tell_owner_[a-f0-9]{8}$/)
})
