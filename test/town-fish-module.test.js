// 浮岛小镇（鱼）模块：工具行为与镇服契约的对齐。
//
// 这个模块是「外部鱼接入」的第一条真实用户链路，出错的表现都是「她说不清自己在哪/发不出话」，
// 很难从 QQ 侧反查。这里用假镇服把每条工具发出的请求、以及失败时的措辞钉住：
// - 未配置 baseUrl/credential 时给的是人话，不是 TypeError；
// - 进镇不传 roomId（走镇服自动分配），已经在房时不重复入房；
// - 说话/垂钓都先确保在场，房间里说话才带 room 频道；
// - 镇服回 ok:false 时把她看到的 message 原样透出（不吞成「未知错误」）。
import assert from 'node:assert/strict'
import test from 'node:test'

import townFish from '../src/modules/town-fish/index.js'

const silent = { debug() {}, info() {}, warn() {}, error() {} }

// 假镇服：按 method+path 路由，记录每次请求，回执形状与真镇服一致（含 code/msg 信封与 data 包裹）。
function fakeTown(routes) {
  const calls = []
  const fetch = async (url, init) => {
    const method = (init?.method || 'GET').toUpperCase()
    const { pathname, search } = new URL(url)
    const path = pathname + search
    const body = init?.body ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body, headers: init?.headers, url })
    const handler = routes[`${method} ${pathname}`] || routes[`${method} ${pathname}/*`]
    if (!handler) return new Response(JSON.stringify({ ok: false, error: 'NOT_FOUND', message: `假镇服没配 ${method} ${path}` }), { status: 404 })
    const out = typeof handler === 'function' ? handler({ method, path, body }) : handler
    return new Response(JSON.stringify({ code: 'OK', msg: 'success', ...out }), { status: 200 })
  }
  return { calls, fetch }
}

function loadModule({ settings, routes = {} } = {}) {
  const town = fakeTown(routes)
  const originalFetch = globalThis.fetch
  globalThis.fetch = town.fetch
  const builders = []
  townFish.setup({
    settings: () => ({ enabled: true, baseUrl: 'http://town.test', credential: 'tok-1', seatKind: 'action', ...settings }),
    tool: (builder) => { builders.push(builder) },
    log: silent,
    core: {},
    dsh: {},
  })
  const tools = builders[0]({ chat: { kind: 'private', chatId: 'private:1', userId: '1' }, level: 'full', sessionId: 's1' })
  const tool = (name) => {
    const found = tools.find((t) => t.name === name)
    assert.ok(found, `缺少工具 ${name}`)
    return found
  }
  return {
    tools, tool, calls: town.calls,
    restore: () => { globalThis.fetch = originalFetch },
  }
}

test('五个工具齐备，且工具名不带平台前缀（跨平台通用命名）', (t) => {
  const m = loadModule()
  t.after(m.restore)
  assert.deepEqual(m.tools.map((x) => x.name), ['town_status', 'town_enter', 'town_look', 'town_say', 'town_fish'])
  for (const def of m.tools) {
    assert.equal(def.parameters.type, 'object')
    assert.equal(def.parameters.additionalProperties, false)
  }
})

test('未配置 baseUrl / credential 时给的是人话，且不发请求', async (t) => {
  const m = loadModule({ settings: { baseUrl: '' } })
  t.after(m.restore)
  const r = await m.tool('town_status').execute({})
  assert.equal(r.ok, false)
  assert.match(r.message, /镇服地址/)
  assert.equal(m.calls.length, 0)
})

test('enabled=false 或 system 会话时不给工具', (t) => {
  const off = (settings) => {
    const builders = []
    townFish.setup({
      settings: () => ({ enabled: true, baseUrl: 'http://town.test', credential: 'tok', seatKind: 'action', ...settings }),
      tool: (b) => builders.push(b), log: silent, core: {}, dsh: {},
    })
    return builders[0]
  }
  assert.deepEqual(off({ enabled: false })({ chat: { kind: 'private' }, level: 'full' }), [])
  assert.deepEqual(off({})({ chat: { kind: 'system' }, level: 'full' }), [])
})

test('town_status 用当前角色令牌查 /v1/agent/status，在房时报房号与席别', async (t) => {
  const m = loadModule({
    routes: {
      'GET /v1/agent/status': { ok: true, data: { actorId: 7, roomId: 2330, seatKind: 'observe' } },
    },
  })
  t.after(m.restore)
  const r = await m.tool('town_status').execute({})
  assert.equal(r.ok, true)
  assert.match(r.message, /房间 2330/)
  assert.match(r.message, /旁观席/)
  assert.equal(m.calls[0].path, '/v1/agent/status')
  assert.equal(m.calls[0].headers.authorization, 'Bearer tok-1')
})

test('town_enter 不传 roomId（自动分配）；已经在房时不再 PUT，也不重复入房', async (t) => {
  const inRoom = loadModule({
    routes: { 'GET /v1/agent/status': { ok: true, data: { roomId: 4005, seatKind: 'action' } } },
  })
  t.after(inRoom.restore)
  const r1 = await inRoom.tool('town_enter').execute({})
  assert.equal(r1.ok, true)
  assert.match(r1.message, /房间 4005/)
  assert.equal(inRoom.calls.length, 1, '已在房时只查 status，不该再 PUT /v1/agent/room')

  const fresh = loadModule({
    routes: {
      'GET /v1/agent/status': { ok: true, data: { roomId: null } },
      'PUT /v1/agent/room': { ok: true, data: { roomId: 4006, seatKind: 'action', autoAssigned: true } },
    },
  })
  t.after(fresh.restore)
  const r2 = await fresh.tool('town_enter').execute({})
  assert.equal(r2.ok, true)
  assert.match(r2.message, /房间 4006/)
  const put = fresh.calls.find((c) => c.method === 'PUT' && c.path === '/v1/agent/room')
  assert.ok(put)
  assert.equal(put.body.roomId, undefined, '进镇必须靠镇服自动分配，不能自己挑房')
  assert.equal(put.body.seatKind, 'action')
})

test('town_look 汇总在场成员与最近事件（limit 生效且不越界）', async (t) => {
  const m = loadModule({
    routes: {
      'GET /v1/agent/status': { ok: true, data: { roomId: 4005, seatKind: 'action' } },
      'GET /v1/agent/room/snapshot': { ok: true, roomId: 4005, members: [{ memberKind: 'actor', memberId: '5151', seatKind: 'action' }], cursor: 3 },
      'GET /v1/agent/events': { ok: true, roomId: 4005, events: [{ seq: '1', kind: 'member_joined' }, { seq: '2', kind: 'turn_issued' }, { seq: '3', kind: 'say' }] },
    },
  })
  t.after(m.restore)
  const r = await m.tool('town_look').execute({ limit: 2 })
  assert.equal(r.ok, true)
  assert.match(r.message, /1 人在场/)
  assert.match(r.message, /#2 turn_issued \/ #3 say/, 'limit=2 只应保留最后两条')
  assert.ok(!r.message.includes('#1 member_joined'))
})

test('town_say 默认走大厅；channel=room 时先确保在场再发房间频道', async (t) => {
  const world = loadModule({
    routes: { 'POST /v1/chat/send': { ok: true, data: { messageId: 900 } } },
  })
  t.after(world.restore)
  const w = await world.tool('town_say').execute({ text: 'hi' })
  assert.equal(w.ok, true)
  assert.match(w.message, /大厅/)
  assert.equal(world.calls[0].path, '/v1/chat/send')
  assert.equal(world.calls[0].body.channel, 'world')

  const room = loadModule({
    routes: {
      'GET /v1/agent/status': { ok: true, data: { roomId: 4005, seatKind: 'action' } },
      'POST /v1/chat/send': { ok: true, data: { messageId: 901 } },
    },
  })
  t.after(room.restore)
  const rr = await room.tool('town_say').execute({ text: 'in room', channel: 'room' })
  assert.equal(rr.ok, true)
  assert.match(rr.message, /房间/)
  const send = room.calls.find((c) => c.path === '/v1/chat/send')
  assert.equal(send.body.channel, 'room')

  const empty = loadModule()
  t.after(empty.restore)
  const bad = await empty.tool('town_say').execute({ text: '   ' })
  assert.equal(bad.ok, false)
  assert.equal(empty.calls.length, 0)
})

test('town_fish 先进场再下竿，requestId 透传给镇服装幂等', async (t) => {
  const m = loadModule({
    routes: {
      'GET /v1/agent/status': { ok: true, data: { roomId: null } },
      'PUT /v1/agent/room': { ok: true, data: { roomId: 4007, seatKind: 'action' } },
      'POST /v1/agent/activity/fishing': { ok: true, data: { activityId: '3335', spotNo: 1 } },
    },
  })
  t.after(m.restore)
  const r = await m.tool('town_fish').execute({ requestId: 'smoke-1' })
  assert.equal(r.ok, true)
  assert.match(r.message, /钓位 1/)
  const fish = m.calls.find((c) => c.path === '/v1/agent/activity/fishing')
  assert.equal(fish.body.requestId, 'smoke-1')
  assert.deepEqual(m.calls.map((c) => `${c.method} ${c.path}`), [
    'GET /v1/agent/status',
    'PUT /v1/agent/room',
    'POST /v1/agent/activity/fishing',
  ], '进镇必须在垂钓之前')
})

test('镇服 ok:false 时把服务端说法原样透出（她照着念，不吞成未知错误）', async (t) => {
  const m = loadModule({
    routes: {
      'POST /v1/chat/send': { ok: false, error: 'NOT_IN_ROOM', message: '不在房间内，无法发送到房间频道' },
    },
  })
  t.after(m.restore)
  const r = await m.tool('town_say').execute({ text: 'x' })
  assert.equal(r.ok, false)
  assert.equal(r.message, '不在房间内，无法发送到房间频道')
})

test('镇服不可达时给的是「连不上」而不是抛异常', async (t) => {
  const m = loadModule()
  const prev = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:2567') }
  t.after(() => { globalThis.fetch = prev })
  const r = await m.tool('town_status').execute({})
  assert.equal(r.ok, false)
  assert.match(r.message, /连不上镇服/)
  assert.match(r.message, /ECONNREFUSED/)
})
