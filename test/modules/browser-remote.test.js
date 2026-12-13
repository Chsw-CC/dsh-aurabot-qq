import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRemoteBrowser } from '../../packages/modules/browser/remote.ts'
import { bindHostPeer } from '../../src/core/runtime/host-owner.ts'
import { createSessions } from '../../packages/modules/platform-accounts/sessions.ts'

function fixture(t) {
  const calls = []
  let tick,
    handler,
    cancelled = false
  const scope = new AbortController()
  const ctx = {
    scope: { isActive: true },
    signal: scope.signal,
    setInterval(fn) {
      tick = fn
      return () => {
        cancelled = true
      }
    },
    server: {
      post(path, fn, opts) {
        assert.equal(opts.access, 'panel')
        handler = fn
      },
      raw: async (req) => Buffer.from(JSON.stringify(req.body)),
    },
  }
  const client = Object.assign(new EventEmitter(), {
    async send(op, params) {
      calls.push([op, params])
      if (op === 'Page.getFrameTree') return { frameTree: { frame: { id: 'root' } } }
    },
    async detach() {
      calls.push(['detach'])
    },
  })
  const page = Object.assign(new EventEmitter(), {
    url: () => 'https://example.com/test',
    viewport: () => ({ width: 1001, height: 501 }),
    isClosed: () => false,
    mainFrame: () => page,
    createCDPSession: async () => client,
  })
  const service = createRemoteBrowser(ctx, new Map([[page, Date.now()]]))
  t.after(() => service.dispose())
  const call = (body, kind = 'owner', origin = 'https://panel.example', options = {}) => {
    const req = {
      headers: {
        host: 'panel.example',
        origin,
        'content-type': 'application/json',
        ...options.headers,
      },
      socket: { localAddress: options.localAddress },
      body,
    }
    bindHostPeer(req, { principal: { kind }, signal: options.signal })
    return handler(req)
  }
  return {
    service,
    page,
    client,
    call,
    calls,
    tick: async () => {
      tick()
      await new Promise(setImmediate)
    },
    cancelled: () => cancelled,
    scope,
  }
}

test('远程窗口只允许同源所有者独占接管，释放重连后旧凭证失效，输入按视口换算', async (t) => {
  const { page, client, call, calls, service, tick, cancelled } = fixture(t)
  let completed = false
  const options = { title: '测试', check: async () => completed }
  const ticket = service.requestInteraction(page, options)
  const id = ticket.id
  assert.throws(() => service.requestInteraction(page, options))
  assert.equal(service.inUse(page), true)
  assert.equal((await call({ action: 'list' }, 'guest')).ok, false)
  for (const origin of ['https://other.test', 'http://panel.example', 'null'])
    assert.equal((await call({ action: 'list' }, 'owner', origin)).ok, false)
  const list = await call({ action: 'list' })
  assert.equal(list.items[0].id, id)
  assert.equal(list.items[0].token, undefined)
  const start = await call({ action: 'attach', id })
  assert.ok(start.token)
  const token = start.token
  assert.equal((await call({ action: 'attach', id })).ok, false)
  const frame = call({ action: 'frame', id, token })
  client.emit('Page.screencastFrame', { sessionId: 1, data: 'test' })
  assert.equal((await frame).image, 'test')
  const events = [
    { type: 'down', x: 0.2, y: 0.4 },
    { type: 'move', x: 0.5, y: 0.8 },
    { type: 'up', x: 0.5, y: 0.9 },
  ]
  assert.equal((await call({ action: 'input', token, id, events })).ok, true)
  assert.deepEqual(
    calls.filter(([op]) => op === 'Input.dispatchMouseEvent').map(([, v]) => [v.x, v.y, v.buttons]),
    [
      [200, 200, 1],
      [500, 400, 1],
      [500, 450, 0],
    ],
  )
  assert.equal((await call({ action: 'input', token, id, events: [{ type: 'other' }] })).ok, false)
  await call({ action: 'release', token, id })
  const next = await call({ action: 'attach', id })
  assert.notEqual(next.token, token)
  assert.equal((await call({ action: 'input', token, id, events })).ok, false)
  assert.equal((await call({ action: 'check', id, token: next.token })).outcome, undefined)
  completed = true
  await tick()
  assert.equal(await ticket.done, 'completed')
  assert.equal(service.inUse(page), false)
  assert.equal(cancelled(), true)
  assert.equal((await call({ action: 'frame', id, token })).image, undefined)
})
test('取消、超时、跨域导航、插件卸载均释放待处理页面', async (t) => {
  const { page, service, tick, scope } = fixture(t)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const create = () =>
    service.requestInteraction(page, {
      title: '测试',
      signal: scope.signal,
      check: async () => false,
    })
  const a = create()
  a.cancel()
  assert.equal(await a.done, 'cancelled')
  const b = create()
  now += 301000
  await tick()
  assert.equal(await b.done, 'timeout')
  const c = create()
  const original = page.url
  page.url = () => 'https://invalid.example'
  page.emit('framenavigated', page)
  assert.equal(await c.done, 'closed')
  page.url = original
  const d = create()
  scope.abort()
  assert.equal(await d.done, 'closed')
  assert.equal(service.inUse(page), false)
})
test('验证时保留冲浪中的原始页面，成功后仅继续原调用一次', async (t) => {
  const { page, service, tick, scope } = fixture(t)
  let state = 'verify',
    launches = 0,
    closed = 0,
    reads = 0,
    got = 0
  const pause = Promise.withResolvers()
  page.goto = async () => {
    got++
    return { status: () => 200 }
  }
  page.url = () => 'https://www.douyin.com/video/123'
  page.evaluate = async (script) => (typeof script === 'string' ? '已继续' : state)
  const browser = Object.assign(new EventEmitter(), {
    pages: async () => [page],
    async close() {
      closed++
      this.emit('disconnected')
    },
  })
  const accounts = createSessions({
    signal: scope.signal,
    on() {},
    dataDir: () => '',
    puppeteer: {
      launch: async (opts) => {
        assert.ok(opts.headless)
        launches++
        return browser
      },
      requestInteraction: service.requestInteraction,
    },
  })
  const result = accounts.withPage(
    '抖音',
    async (p) => {
      reads++
      await p.goto(page.url())
      return p.evaluate('read()')
    },
    scope.signal,
    pause.resolve,
  )
  assert.equal(await pause.promise, 'verify')
  const first = accounts.status('抖音')
  assert.equal(first.pending, 'remote')
  assert.ok(first.interactionId)
  await accounts.openLogin('抖音')
  assert.equal(accounts.status('抖音').interactionId, first.interactionId)
  assert.equal(closed, 0)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  state = 'public'
  await tick()
  now += 1200
  await tick()
  assert.equal(await result, '已继续')
  assert.deepEqual([launches, closed, reads, got], [1, 1, 1, 1])
  assert.equal(accounts.status('抖音').pending, null)
})

test('Pocket 转发后的 HTTP 入口复用 DSH 所有者会话，失效后不返回等待中的画面', async (t) => {
  const { call, service, page, client } = fixture(t)
  const host = '127.0.0.1:8787'
  const origin = 'http://' + host
  const lifetime = new AbortController()
  const options = { headers: { host }, localAddress: '127.0.0.1', signal: lifetime.signal }
  const post = (body) => call(body, 'owner', origin, options)
  const { id } = service.requestInteraction(page, { title: '验证', check: async () => false })
  const list = { action: 'list' }
  assert.equal((await call(list, 'guest', origin, options)).ok, false)
  assert.equal((await call(list, 'owner', 'http://127.0.0.1:8790', options)).ok, false)
  assert.equal(
    (
      await call(list, 'owner', origin, {
        ...options,
        headers: { host, 'content-type': 'text/plain' },
      })
    ).ok,
    false,
  )
  assert.equal((await post(list)).items[0].id, id)
  const { token } = await post({ action: 'attach', id })
  assert.ok(token)
  const frame = post({ action: 'frame', id, token })
  await new Promise(setImmediate)
  lifetime.abort()
  client.emit('Page.screencastFrame', { sessionId: 1, data: 'private' })
  const response = await frame
  assert.equal(response.ok, false)
  assert.equal(response.image, undefined)
  assert.equal((await post({ action: 'input', id, token, events: [] })).ok, false)
})

test('HTTP 局域网入口校验实际网卡、端口和身份，不信任转发头', async (t) => {
  const { call } = fixture(t)
  const host = '192.168.1.20:7654'
  const origin = 'http://' + host
  const options = { headers: { host }, localAddress: '::ffff:192.168.1.20' }
  const list = { action: 'list' }
  assert.equal((await call(list, 'owner', origin, options)).ok, true)
  assert.equal((await call(list, 'guest', origin, options)).ok, false)
  assert.equal((await call(list, 'owner', 'http://192.168.1.20:7655', options)).ok, false)
  assert.equal(
    (
      await call(list, 'owner', origin, {
        headers: { host, 'x-forwarded-host': host },
        localAddress: '10.0.0.2',
      })
    ).ok,
    false,
  )
  assert.equal(
    (
      await call(list, 'owner', 'http://203.0.113.1', {
        headers: { host: '203.0.113.1' },
        localAddress: '203.0.113.1',
      })
    ).ok,
    false,
  )
})
