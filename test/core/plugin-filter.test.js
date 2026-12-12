import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  evalFilterExpression,
  matchesPluginFilter,
  normalizePluginFilters,
  validateFilterExpression,
} from '../../src/core/module/filter.ts'
import { namedModuleDef } from '../../src/core/module/loader.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'
import { Pipeline } from '../../src/core/pipeline/index.ts'

test('插件过滤器规则求值：与/或条件组、全部字段与操作符', () => {
  const filters = normalizePluginFilters({
    bili: {
      mode: 'or',
      groups: [
        {
          mode: 'and',
          rules: [
            { field: 'isDirect', op: 'eq', value: false },
            { field: 'guildId', op: 'in', value: ['1001', '1002'] },
            { field: 'platform', op: 'eq', value: 'onebot' },
          ],
        },
        {
          mode: 'and',
          rules: [
            { field: 'authority', op: 'gte', value: 5 },
            { field: 'userId', op: 'neq', value: 'blocked' },
          ],
        },
      ],
    },
  })
  const cfg = filters.bili
  assert.equal(
    matchesPluginFilter(cfg, {
      isDirect: false,
      guildId: '1001',
      platform: 'onebot',
      authority: 1,
      userId: 'u1',
    }),
    true,
  )
  assert.equal(
    matchesPluginFilter(cfg, {
      isDirect: false,
      guildId: '9999',
      platform: 'onebot',
      authority: 1,
      userId: 'u1',
    }),
    false,
  )
  assert.equal(
    matchesPluginFilter(cfg, {
      isDirect: true,
      guildId: '',
      platform: 'telegram',
      authority: 5,
      userId: 'owner',
    }),
    true,
  )
  assert.equal(matchesPluginFilter(undefined, { userId: 'anyone' }), true)
})

test('社区插件 ctx.middleware / ctx.command / ctx.on(message) 统一受插件过滤器约束', async () => {
  const pipeline = new Pipeline()
  const listeners = new Map()
  const hits = []
  let filterCfg = normalizePluginFilters({
    demo: {
      mode: 'and',
      groups: [{ mode: 'and', rules: [{ field: 'userId', op: 'eq', value: 'vip' }] }],
    },
  }).demo

  const api = {
    id: 'demo',
    version: '1.0.0',
    apiVersion: 3,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    core: {},
    dsh: {},
    settings: () => ({}),
    saveSettings: () => ({}),
    setConfig() {},
    config: () => ({}),
    use: () => null,
    lazy: () => ({}),
    has: () => false,
    defineTool: (s) => s,
    tool: () => () => {},
    on: (ev, fn) => {
      const list = listeners.get(ev) || []
      list.push(fn)
      listeners.set(ev, list)
      return () => {}
    },
    emit() {},
    every: () => () => {},
    later: () => () => {},
    onDispose: () => () => {},
    context: () => () => {},
    rule: () => () => {},
    tempDir: () => '',
    dataDir: () => '',
    proactive: {},
    ask: async () => {},
    think: async () => '',
    thinkCooldown: () => null,
    chatLog: {},
    http: {
      body: async () => ({}),
      raw: async () => Buffer.alloc(0),
      query: () => ({}),
      send() {},
    },
    media: { download: async () => Buffer.alloc(0) },
    turnFromOwner: () => false,
    text: {},
    route: () => () => {},
  }

  const ctx = createPluginContext(api, {
    pipeline,
    sessionFilter: (session) => matchesPluginFilter(filterCfg, session),
  })
  ctx.middleware((session, next) => {
    hits.push('mw:' + session.userId)
    return next()
  })
  ctx.command('hello').action(({ session }) => {
    hits.push('cmd:' + session.userId)
  })
  ctx.on('message', (session) => {
    hits.push('evt:' + session.userId)
  })

  const emitMessage = (session) => {
    for (const fn of listeners.get('message') || []) fn(session)
  }

  const guest = { content: '/hello', userId: 'guest', authority: 1 }
  emitMessage(guest)
  await pipeline.dispatch(guest)
  assert.deepEqual(hits, [])

  const vip = { content: '/hello', userId: 'vip', authority: 1 }
  emitMessage(vip)
  await pipeline.dispatch(vip)
  assert.deepEqual(hits, ['evt:vip', 'cmd:vip'])

  await pipeline.dispatch({ content: 'plain text', userId: 'vip', authority: 1 })
  assert.deepEqual(hits, ['evt:vip', 'cmd:vip', 'mw:vip'])
})

test('插件导出 export const filter = false 被模块定义提取', () => {
  const def = namedModuleDef({ name: 'db-plugin', filter: false, apply() {} })
  assert.equal(def?.filter, false)
  const defaultDef = namedModuleDef({ name: 'normal-plugin', apply() {} })
  assert.equal(defaultDef?.filter, undefined)
})

test('自然语言生成的布尔表达式安全解析与多频道/多用户/与或非求值', () => {
  const checked = validateFilterExpression(
    "```js\nif (session.guildId !== '234' && !(session.guildId === '456' && session.userId === 'A'))\n```",
  )
  assert.equal(checked.ok, true)
  if (!checked.ok) return
  const cfg = normalizePluginFilters({
    demo: {
      prompt: '群123可触发，群234不可触发，群456用户A不可触发',
      expression: checked.expression,
    },
  }).demo
  assert.equal(matchesPluginFilter(cfg, { guildId: '123', userId: 'A' }), true)
  assert.equal(matchesPluginFilter(cfg, { guildId: '234', userId: 'B' }), false)
  assert.equal(matchesPluginFilter(cfg, { guildId: '456', userId: 'A' }), false)
  assert.equal(matchesPluginFilter(cfg, { guildId: '456', userId: 'B' }), true)
  assert.equal(matchesPluginFilter(cfg, { guildId: '789', userId: 'C' }), true)

  assert.equal(
    evalFilterExpression(
      "(['100', '200'].includes(session.channelId) && ['u1', 'u2'].includes(session.userId)) || session.authority >= 5",
      { channelId: '200', userId: 'u2', authority: 1 },
    ),
    true,
  )
  assert.equal(
    evalFilterExpression(
      "(['100', '200'].includes(session.channelId) && ['u1', 'u2'].includes(session.userId)) || session.authority >= 5",
      { channelId: '200', userId: 'u3', authority: 1 },
    ),
    false,
  )
  assert.equal(validateFilterExpression('process.exit(1)').ok, false)
  assert.equal(validateFilterExpression('session.constructor.constructor("return 1")()').ok, false)
})
