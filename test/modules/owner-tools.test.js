import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, Config } from '../../packages/modules/owner-commands/index.ts'
import { schemaDefaults } from '../../src/core/config/shape/schema.ts'

test('主人命令默认只提供工具，执行时重新校验当前权限', async () => {
  const registered = []
  let build
  const ctx = {
    config: schemaDefaults(Config),
    provide() {},
    command(name) {
      registered.push(name)
    },
    tool: (fn) => {
      build = fn
    },
    defineTool: (tool) => tool,
    turnFromOwner: () => true,
    bots: { get: () => ({ id: 'sandbox-bot', selfId: 'sandbox-bot' }) },
    root: { config: {} },
    get: () => null,
  }
  apply(ctx)
  assert.deepEqual(registered, [])
  assert.deepEqual(Object.keys(ctx.config).sort(), ['help', 'inspect', 'mood', 'state'])
  const session = { authority: 3 }
  const where = {
    session,
    sessionId: 's',
    chat: { chatId: 'example', kind: 'group' },
    actors: () => ['a'],
    target: { platform: 'sandbox', botId: 'sandbox-bot', type: 'group', id: 'g' },
  }
  assert.deepEqual(build(where), [])
  session.authority = 4
  const tools = build(where)
  assert.ok(tools.some((t) => t.name === 'remember_for_owner'))
  const activity = tools.find((t) => t.name === 'set_chat_activity')
  session.authority = 1
  assert.equal((await activity.execute({ mode: 'silent' })).ok, false)
})
