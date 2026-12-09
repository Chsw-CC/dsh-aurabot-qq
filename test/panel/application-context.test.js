import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context as CordisContext } from 'cordis'
import { Context } from '../../src/core/module/context/runtime.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'
import {
  bindApplication,
  linkServices,
  renderComponents,
} from '../../src/core/module/context/application.ts'
import { createModuleEvents } from '../../src/core/module/kernel/events.ts'
import { ServiceRegistry } from '../../src/core/service/registry.ts'
import { botCollection } from '../../src/core/bot/instance/registry.ts'
import { Pipeline } from '../../src/core/pipeline/index.ts'

function setup(t, bots = []) {
  const root = new Context()
  const services = new ServiceRegistry()
  const unlink = linkServices(root, services)
  const pipeline = new Pipeline()
  const unbind = bindApplication(pipeline, root)
  const events = createModuleEvents((_, event, error) => assert.fail(event + ': ' + error))
  const controller = new AbortController()
  const cleanups = new Set()
  const track = (fn) => {
    const off = () => {
      if (cleanups.delete(off)) return fn()
    }
    cleanups.add(off)
    return off
  }
  const ctx = createPluginContext(
    {
      id: 'demo',
      signal: controller.signal,
      config: () => ({}),
      settings: () => ({}),
      has: () => false,
      use: () => null,
      on: (event, fn, options) => track(events.subscribe('demo', event, fn, options)),
      onDispose: track,
      later: (ms, fn) => {
        const timer = setTimeout(fn, ms)
        return track(() => clearTimeout(timer))
      },
    },
    { pipeline, services, bots: botCollection(bots), hostContext: root, dispatch: events.dispatch },
  )
  const stop = () => {
    controller.abort()
    for (const fn of [...cleanups].reverse()) fn()
  }
  t.after(async () => {
    stop()
    unbind()
    unlink()
    await root.stop()
  })
  return { root, ctx, pipeline, stop }
}

test('once survives a nonmatching event, unsubscribes before re-entry and obeys prepend', (t) => {
  const { ctx } = setup(t)
  const view = ctx.platform('nextchat').self('42')
  const hits = []
  const session = { platform: 'nextchat', selfId: '42', type: 'group' }
  ctx.on('tick', () => hits.push('all'))
  view.once(
    'tick',
    () => {
      hits.push('once')
      ctx.emit(session, 'tick')
    },
    true,
  )
  ctx.emit({ ...session, selfId: '43' }, 'tick')
  ctx.emit(session, 'tick')
  assert.deepEqual(hits, ['all', 'once', 'all', 'all'])
})

test('debounce coalesces the last arguments and supports manual and instance disposal', async (t) => {
  const { ctx, stop } = setup(t)
  const calls = []
  const run = ctx.debounce((...args) => calls.push(args), 1)
  run('first')
  run('last', 2)
  await new Promise((resolve) => setTimeout(resolve, 12))
  run('cancel')
  run.dispose()
  run('after dispose')
  const other = ctx.debounce(() => calls.push('leak'), 1)
  other()
  stop()
  other()
  await new Promise((resolve) => setTimeout(resolve, 12))
  assert.deepEqual(calls, [['last', 2]])
})

test('Session selectors, option parsing and message matching run in the host pipeline', async (t) => {
  const { root, ctx, pipeline } = setup(t)
  const session = {
    platform: 'nextchat',
    selfId: '42',
    userId: 'a',
    guildId: 'g',
    channelId: 'c',
    type: 'group',
    authority: 4,
  }
  const view = ctx.platform('nextchat').self('42').exclude(ctx.user('b'))
  const reference = root.platform('nextchat').self('42').exclude(root.user('b'))
  for (const s of [session, { ...session, userId: 'b' }, { ...session, selfId: '0' }])
    assert.equal(view.filter(s), reference.filter(s))
  view
    .command('lookup <name:string>', 'query')
    .option('limit', '-n <count:number>')
    .action(({ options }, name) => [options.limit, name])
  const found = await pipeline.dispatch({ ...session, content: '/lookup -n 3 "two words"' })
  assert.deepEqual(found.value, [3, 'two words'])
  view.match(/^hello (.*)$/, (_, captures) => 'hi ' + captures[1])
  assert.equal((await pipeline.dispatch({ ...session, content: 'hello world' })).value, 'hi world')
})

test('injected command follows provider removal and later reactivation', async (t) => {
  const { ctx, root, pipeline } = setup(t)
  const seen = []
  ctx.inject(['example'], (child) => {
    seen.push(child.get('example').id)
    child.command('feature').action(() => 'yes')
    child.on('dispose', () => seen.push('off'))
  })
  const first = ctx.provide('example', { id: 1 })
  await root.lifecycle.flush()
  assert.equal((await pipeline.dispatch({ content: '/feature', authority: 1 })).value, 'yes')
  first()
  await root.lifecycle.flush()
  assert.equal((await pipeline.dispatch({ content: '/feature' })).handled, false)
  ctx.provide('example', { id: 2 })
  await root.lifecycle.flush()
  assert.deepEqual(seen, [1, 'off', 2])
})

test('component rendering uses the same application as plugin registration', async (t) => {
  const { ctx, pipeline } = setup(t)
  const off = ctx.component('demo-greet', (attrs) => 'Hello ' + attrs.name)
  const nodes = [{ type: 'demo-greet', attrs: { name: 'A' }, children: [] }]
  assert.equal(
    (await renderComponents(pipeline, nodes, { type: 'send' }))[0].attrs.content,
    'Hello A',
  )
  off()
  assert.equal(await renderComponents(pipeline, nodes, {}), nodes)
})

test('set activates an earlier inject and isolated registrations remain separate', async (t) => {
  const { ctx, root } = setup(t)
  const isolated = ctx.isolate('probe')
  const seen = []
  ctx.inject(['probe'], (child) => {
    seen.push(child.probe)
    child.on('dispose', () => seen.push('off'))
  })
  const off = isolated.set('probe', 'private')
  await root.lifecycle.flush()
  assert.equal(isolated.get('probe'), 'private')
  assert.equal(ctx.get('probe'), null)
  const stop = ctx.set('probe', 'public')
  await root.lifecycle.flush()
  assert.deepEqual(seen, ['public'])
  stop()
  await root.lifecycle.flush()
  assert.deepEqual(seen, ['public', 'off'])
  assert.equal(isolated.probe, 'private')
  off()
})

test('root, class plugins, ready and chained events use their public context', async (t) => {
  const { ctx, root } = setup(t)
  assert.equal(ctx.root, ctx.root.root)
  assert.equal(ctx.root, ctx.app)
  assert.equal(ctx.root.bots, ctx.bots)
  assert.equal(ctx.platform('demo').root, ctx.root)
  const calls = []
  class Feature {
    constructor(child, config) {
      calls.push(config.name)
      child.on('ready', () => {
        calls.push('ready')
      })
      child.on('dispose', () => {
        calls.push('off')
      })
    }
  }
  const fork = ctx.plugin(Feature, { name: 'init' })
  await root.start()
  await root.lifecycle.flush()
  fork.dispose()
  await root.lifecycle.flush()
  assert.deepEqual(calls, ['init', 'ready', 'off'])
  ctx.on('number', (x) => x + 1)
  ctx.on('number', (x) => x * 2)
  assert.equal(ctx.chain('number', 3), 8)
  assert.equal(await ctx.waterfall('number', 3), 8)
})

test('broadcast uses assigned channels, silent flags and original platform receipts', async (t) => {
  const sent = []
  const bot = {
    platform: 'demo',
    id: 'adapter',
    selfId: '42',
    status: 'online',
    sendMessage: async (id, message) => {
      sent.push([id, message])
      return ['receipt-' + id]
    },
  }
  const { ctx } = setup(t, [bot])
  ctx.provide('database', {
    get: async () =>
      [
        ['open', '42', 0],
        ['quiet', '42', 4],
        ['other', '9', 0],
        ['unassigned', '', 0],
      ].map(([id, assignee, flag]) => ({
        platform: 'demo',
        botId: 'adapter',
        kind: 'group',
        id,
        assignee,
        flag,
      })),
  })
  assert.deepEqual(await ctx.broadcast('one'), ['receipt-open'])
  assert.deepEqual(await ctx.broadcast(['demo:quiet'], 'two', true), ['receipt-quiet'])
  assert.deepEqual(await ctx.broadcast(['demo:other'], 'three', true), [])
  assert.deepEqual(sent, [
    ['open', 'one'],
    ['quiet', 'two'],
  ])
})

test('native command registry, subcommands, option permissions and shortcuts share the dispatch path', async (t) => {
  const { ctx, pipeline } = setup(t)
  const events = []
  ctx.on('command-added', (cmd) => events.push(cmd.name))
  const group = ctx.command('group', { authority: 1 })
  group
    .subcommand('.lookup <key:string>', '查找')
    .option('admin', '-a', { authority: 4 })
    .action(({ options }, key) => key + (options.admin ? '!' : ''))
    .shortcut('quick lookup', { args: ['alpha'] })
  const send = (content, authority = 1) =>
    pipeline.dispatch({ content, authority, type: 'private', isDirect: true })
  assert.deepEqual(events, ['group', 'group.lookup'])
  assert.equal(ctx.$commander.get('group.lookup').parent.name, 'group')
  assert.equal((await send('/group.lookup -a x', 4)).value, 'x!')
  assert.notEqual((await send('/group.lookup -a x')).value, 'x!')
  assert.equal((await send('quick lookup')).value, 'alpha')
  assert.equal(ctx.satori.bots, ctx.bots)
})

test('plugin contexts expose the host facilities of the Cordis 4 root', (t) => {
  const { ctx, root } = setup(t)
  assert.ok(root instanceof CordisContext)
  const keys = new Set([
    ...'root reflect scope registry lifecycle baseDir filter app options waterfall chain before extend isolate intercept'.split(
      ' ',
    ),
  ])
  for (const key of keys) {
    assert.equal(typeof ctx[key], typeof root[key], key)
    assert.equal(ctx[key] == null, root[key] == null, key)
  }
  assert.equal('bot' in ctx, false)
})

test('model declarations made before database startup reach current and replacement drivers', async (t) => {
  const { ctx, root } = setup(t)
  const tables = []
  ctx.model.extend('probe', { id: 'unsigned' }, { primary: 'id' })
  const off = ctx.provide('database', {
    extend(name) {
      tables.push(name)
    },
  })
  await root.lifecycle.flush()
  assert.deepEqual(tables, ['probe'])
  off()
  await root.lifecycle.flush()
  ctx.provide('database', {
    extend(name) {
      tables.push(name)
    },
  })
  await root.lifecycle.flush()
  assert.deepEqual(tables, ['probe', 'probe'])
})
