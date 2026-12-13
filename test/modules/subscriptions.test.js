import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { startDatabase } from '../../packages/modules/database/engine.ts'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'
import { chatNotice } from '../../packages/adapters/qq/onebot-v11/src/notices.ts'
import { inboundOf } from '../../packages/adapters/qq/onebot-v11/src/inbound.ts'
import { apply, selectTargets } from '../../packages/modules/subscriptions/index.ts'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'subscription-board-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const delivered = []
  const bots = ['qq', 'telegram'].map((platform, i) => ({
    platform,
    id: platform + self(i),
    selfId: self(i),
    status: 'online',
    sendMessage: async (id) => {
      delivered.push([platform, id])
      return ['m']
    },
    sendPrivateMessage: async (id) => {
      delivered.push(['private', id])
      return ['p']
    },
  }))
  function self(i) {
    return String(100 + i)
  }
  const gate = {
    groups: [
      { platform: 'qq', id: '1' },
      { platform: 'telegram', id: 'room*' },
    ],
    privateUsers: [{ platform: 'telegram', id: '8' }],
    blockedUsers: [],
    blockedGroups: [],
  }
  const origin = { type: 'group', id: '1', botId: bots[0].id, platform: 'qq', selfId: '100' }
  const ctx = {
    root: { config: { enabled: true, inboundAccess: gate } },
    signal: new AbortController().signal,
    bots: { list: () => bots, get: (id) => bots.find((b) => b.id === id) },
    require: () => ({
      list: (table, platform) => ({
        rows:
          platform === 'qq'
            ? []
            : table === 'channels'
              ? [
                  { id: 'room3', kind: 'channel', name: '开发频道' },
                  { id: 'unknown', kind: 'group', name: '不可见' },
                ]
              : [
                  { id: '8', kind: 'user', alias: '小绘', channelId: ['room3', 'unknown'] },
                  { id: '9', kind: 'user', channelId: [] },
                ],
      }),
    }),
    server: {
      get: (path, f) => (ctx[path === '/subscriptions/board' ? 'read' : 'targets'] = f),
      post: (_, f) => (ctx.write = f),
      body: (x) => x,
    },
    dataDir: (f) => join(root, f),
    text: { sent: (r) => r?.length > 0 },
    logger: { warn() {} },
    provide: (_, v) => (ctx.api = v),
    on() {},
  }
  const plugin = 'owner/plugin@1'
  const feature = 'feed'
  function start() {
    apply(ctx)
    return ctx.api.register(plugin, {
      name: '更新',
      features: [
        { id: feature, name: '动态' },
        { id: 'game', name: '游戏' },
      ],
      origins: () => [origin],
    })
  }
  const off = start()
  const save = (routes, revision = 0, reset = false) =>
    ctx.write({ plugin, feature, revision, routes, reset })
  const send = (key, options = {}, signal) =>
    ctx.api.publish(plugin, { feature, key, content: 'test', ...options }, signal)
  return { ctx, bots, gate, origin, delivered, send, save, start, off }
}
const all = (...targets) => ({ mode: 'all', targets, chance: 100 })
test('多个分支独立抽取，跨分支去重，概率按分支生效', () => {
  const routes = [
    all('A'),
    { mode: 'one', targets: ['B', 'C'], chance: 100 },
    all('A'),
    { ...all('D'), chance: 25 },
  ]
  assert.deepEqual(
    selectTargets(routes, (n) => n - 1),
    ['A', 'C'],
  )
  assert.deepEqual(
    selectTargets(routes, () => 0),
    ['A', 'B', 'D'],
  )
})
test('只列出白名单中的真实频道、私聊与明确指定的群，保存复核，按功能隔离，删除后停推', async (t) => {
  const { ctx, gate, delivered, send, save, origin, off } = fixture(t)
  const board = await ctx.read()
  assert.deepEqual(
    board.targets.map((x) => x.id),
    ['1', 'room3', '8'],
  )
  assert.deepEqual(board.targets[2].seenIn, ['开发频道'])
  const [a, b, c] = board.targets.map((t) => t.key)
  assert.deepEqual(board.sources[0].features[0].routes, [all(a)])
  assert.equal((await send('old', { source: origin })).ok, true)
  assert.equal((await save([all('unknown')])).ok, false)
  assert.equal((await save([all(a, b, c), all(c)])).ok, true)
  assert.equal((await save([])).ok, false)
  assert.equal((await send('new')).receipts.length, 3)
  assert.deepEqual(delivered, [
    ['qq', '1'],
    ['qq', '1'],
    ['telegram', 'room3'],
    ['private', '8'],
  ])
  assert.equal((await send('new')).receipts.length, 0)
  assert.equal((await send('new', { feature: 'game' })).ok, false)
  gate.blockedUsers.push({ platform: 'telegram', id: '8', enforced: true })
  assert.equal((await send('blocked')).receipts.length, 2)
  assert.equal((await save([all(c)], 1)).ok, false)
  assert.equal((await save([], 1)).ok, true)
  assert.equal((await send('mute', { source: origin })).ok, false)
  assert.equal((await save([], 2, true)).ok, true)
  assert.equal((await send('restore', { source: origin })).receipts.length, 1)
  off()
  assert.deepEqual((await ctx.read()).sources, [])
  assert.equal((await send('off', { source: origin })).ok, false)
})
test('重启后随机结果和成功回执保留，重试不会改投，换号、超时、停用和取消都阻断发送', async (t) => {
  const { ctx, save, start, bots, send, delivered } = fixture(t)
  const [a, b, c] = (await ctx.read()).targets.map((t) => t.key)
  await save([all(a), { mode: 'one', targets: [b, c], chance: 100 }])
  const broken = async (id) => {
    delivered.push(['failed', id])
    throw Error('offline')
  }
  const before = { ...bots[1] }
  bots[1].sendMessage = bots[1].sendPrivateMessage = broken
  assert.equal((await send('retry')).ok, false)
  Object.assign(bots[1], before)
  start()
  const clock = Date.now
  t.mock.method(Date, 'now', () => clock() + 6100)
  assert.equal((await send('retry')).ok, true)
  assert.equal(delivered.length, 3)
  assert.equal(delivered[1][1], delivered[2][1])
  assert.equal((await send('old', { expiresAt: clock() })).ok, false)
  assert.equal((await send('cancel', {}, AbortSignal.abort())).ok, false)
  bots[1].selfId = 'replacement'
  assert.equal((await send('account')).receipts.length, 1)
  ctx.root.config.enabled = false
  assert.equal((await send('disabled')).ok, false)
  assert.equal(delivered.length, 4)
})
test('投递途中撤回授权，尚未发送的目标立即被阻断', async (t) => {
  const { ctx, bots, gate, send, save, delivered } = fixture(t)
  const [a, b, c] = (await ctx.read()).targets.map((t) => t.key)
  await save([all(a, b, c)])
  bots[0].sendMessage = async () => {
    gate.groups = []
    gate.privateUsers = []
    return ['ok']
  }
  assert.equal((await send('change')).receipts.length, 1)
  assert.deepEqual(delivered, [])
})

test('来源随订阅增删，一个群只能发布自己绑定的 UID，分类旧连线不复用', async (t) => {
  const { ctx, gate, origin, delivered, off } = fixture(t)
  off()
  gate.groups.push({ platform: 'qq', id: '2' })
  const second = { ...origin, id: '2' }
  const plugin = 'owner/dynamic'
  const first = { id: 'up:11', name: '同名', origins: [origin] }
  const other = { id: 'up:22', name: '同名', origins: [second] }
  const entries = []
  const send = (feature, source, key) =>
    ctx.api.publish(plugin, { feature, source, key, content: '动态' })
  const [a, b] = (await ctx.read()).targets.map((t) => t.key)
  const save = (feature, routes, revision = 0) => ctx.write({ plugin, feature, revision, routes })
  const old = ctx.api.register(plugin, { name: '动态', features: [{ id: 'draw', name: '图文' }] })
  assert.equal((await save('draw', [all(a, b)])).ok, true)
  old()
  ctx.api.register(plugin, { name: '动态', features: async () => entries })
  const list = async () => (await ctx.read()).sources[0].features
  assert.deepEqual(await list(), [])
  entries.push(first, other)
  assert.deepEqual(
    (await list()).map((f) => f.routes),
    [[all(a)], [all(b)]],
  )
  assert.equal((await send(first.id, second, 'bad')).ok, false)
  assert.equal((await save('draw', [all(a, b)], 1)).ok, false)
  assert.equal((await send(first.id, origin, 'same')).ok, true)
  assert.equal((await send(other.id, second, 'same')).ok, true)
  assert.deepEqual(delivered, [
    ['qq', '1'],
    ['qq', '2'],
  ])
  assert.equal((await save(first.id, [all(a)])).ok, true)
  assert.equal((await send(first.id, second, 'bad2')).ok, false)
  assert.equal(ctx.api.configured(plugin, other.id), undefined)
  const previous = (await list())[0]
  first.origins.push(second)
  const stale = await ctx.write({
    plugin,
    feature: first.id,
    revision: previous.revision,
    bindingRevision: previous.bindingRevision,
    routes: [all(a)],
  })
  assert.equal(stale.ok, false)
  assert.match(stale.message, /订阅名单/)
  assert.equal((await send(first.id, origin, 'both')).receipts.length, 2)
  assert.equal((await send(first.id, second, 'both')).receipts.length, 0)
  first.origins.shift()
  assert.equal((await send(first.id, second, 'remaining')).receipts.length, 1)
  assert.deepEqual(delivered.at(-1), ['qq', '2'])
  entries.shift()
  assert.deepEqual(
    (await list()).map((f) => f.id),
    ['up:22'],
  )
  assert.equal((await send(first.id, second, 'deleted')).ok, false)
  assert.equal((await save(first.id, [all(b)], 3)).ok, false)
})

test('同名玩家的暂停、广播和恢复独立，重复订阅不继承已删除绑定的连线', async (t) => {
  const { ctx, origin, delivered } = fixture(t)
  const plugin = 'owner/steam'
  const alice = { id: 'steam:1', name: '鱼', origins: [{ ...origin, binding: 'old' }] }
  const bob = { id: 'steam:2', name: '鱼', origins: [origin] }
  ctx.api.register(plugin, { name: '玩家', features: () => [alice, bob] })
  const [a, b] = (await ctx.read()).targets.map((t) => t.key)
  const save = (feature, routes, revision = 0, reset = false) =>
    ctx.write({ plugin, feature, revision, routes, reset })
  const send = (feature, key) =>
    ctx.api.publish(plugin, { feature, source: origin, key, content: '游戏' })
  assert.equal((await save(alice.id, [all(b)])).ok, true)
  assert.equal((await save(bob.id, [])).ok, true)
  assert.equal((await send(bob.id, 'start')).ok, false)
  for (const event of ['start', 'switch', 'end'])
    assert.equal((await send(alice.id, event)).ok, true)
  assert.deepEqual(delivered, Array(3).fill(['telegram', 'room3']))
  assert.equal((await save(bob.id, [], 1, true)).ok, true)
  assert.equal((await send(bob.id, 'resume')).ok, true)
  alice.origins[0].binding = 'replacement'
  assert.equal((await send(alice.id, 'replacement')).ok, true)
  assert.deepEqual(delivered.slice(-2), [
    ['qq', '1'],
    ['qq', '1'],
  ])
  assert.deepEqual(
    (await ctx.read()).sources[1].features.map((f) => f.routes),
    [[all(a)], [all(a)]],
  )
})

test('订阅白名单按机器人补全群名，持久化后不重复查询，保留备注、私聊和新消息里的名称', async (t) => {
  const { ctx, gate, bots } = fixture(t)
  const root = mkdtempSync(join(tmpdir(), 'subscription-names-'))
  const legacy = join(root, 'identity.sqlite')
  const backend = { path: join(root, 'db.sqlite') }
  const directory = createIdentityDirectory(() => legacy, () => ({}))
  let engine = await startDatabase(backend, legacy, directory)
  t.after(async () => {
    await engine.close()
    directory.close()
    rmSync(root, { recursive: true, force: true })
  })
  ctx.require = () => directory
  const scope = { platform: 'qq', botId: bots[0].id }
  const calls = []
  const bot = new OneBotBot({
    id: scope.botId,
    selfId: '100',
    isConnected: () => true,
    call: async (action, params) => {
      calls.push([action, params.group_id])
      if (params.group_id === '3') throw Error('未授权')
      return { group_id: params.group_id, group_name: ' 测试群' + params.group_id + ' ' }
    },
  })
  bot.markOnline()
  bots[0] = bot
  gate.groups = ['1', '2', '3', '4'].map((id) => ({ platform: 'qq', id }))
  gate.privateUsers = [{ platform: 'qq', id: '1' }]
  const message = (id, name) =>
    inboundOf({ message_type: 'group', group_id: id, group_name: name, user_id: '1', message: [] })
  await directory.observe(scope, message('1'))
  await directory.observe(scope, message('4', '已知名称'))
  await directory.observe(scope, message('4', '4'))
  await directory.observe(scope, message('5'))
  await directory.observe({ ...scope, botId: 'other' }, message('1', '其他机器人'))
  const [board, other] = await Promise.all([ctx.read(), ctx.read()])
  assert.deepEqual((await ctx.targets()).targets, board.targets)
  assert.deepEqual(other.targets, board.targets)
  assert.deepEqual(calls, ['1', '2', '3'].map((id) => ['get_group_info', id]))
  const group = (rows, id) => rows.find((row) => row.type === 'group' && row.id === id)
  assert.equal(group(board.targets, '1').name, '测试群1')
  assert.equal(group(board.targets, '2').name, '测试群2')
  assert.equal(group(board.targets, '3').name, '3')
  assert.equal(group(board.targets, '4').name, '已知名称')
  assert.equal(group(board.targets, '5'), undefined)
  assert.equal(board.targets.find((row) => row.type === 'private').name, '1')
  assert.equal((await engine.service.get('channel', { ...scope, id: '2' }))[0].name, '测试群2')
  await directory.setNickname({ ...scope, kind: 'group', id: '1' }, '备注')
  const notice = chatNotice({
    post_type: 'notice',
    notice_type: 'notify',
    sub_type: 'group_name',
    group_id: '1',
    name_new: '改名后',
  })
  assert.equal(notice.action, 'group-name')
  await directory.observeChannelName(scope, notice.type, notice.channelId, notice.value)
  await directory.observe(scope, message('1', '   '))
  const fresh = await ctx.read()
  assert.equal(group(fresh.targets, '1').name, '改名后')
  assert.equal(calls.length, 3)

  const reply = Promise.withResolvers()
  const channelBot = {
    ...bots[1],
    getChannel: (id, kind) => {
      assert.equal(id, 'room3')
      assert.equal(kind, 'channel')
      return reply.promise
    },
  }
  const channelScope = { platform: channelBot.platform, botId: channelBot.id }
  const pending = directory.resolveChannelName(channelBot, 'channel', 'room3')
  await directory.observe(channelScope, {
    type: 'channel',
    channelId: 'room3',
    channelName: '新频道名',
    userId: '8',
  })
  reply.resolve({ type: 'text', id: 'room3', name: '旧频道名' })
  await pending
  const channelRows = directory.list('channels', channelScope.platform, channelScope.botId, '', 10, 0)
  assert.equal(channelRows.rows[0].name, '新频道名')
  await engine.close()
  engine = await startDatabase(backend, legacy, directory)
  bot.markOffline()
  const offline = await ctx.read()
  assert.equal(group(offline.targets, '2').name, '测试群2')
  assert.equal(group(offline.targets, '1').key, group(board.targets, '1').key)
  const first = directory.list('channels', 'qq', scope.botId, '改名后', 10, 0).rows[0]
  assert.equal(first.nickname, '备注')
  assert.equal(directory.list('channels', 'qq', 'other', '', 10, 0).rows[0].name, '其他机器人')
  assert.equal(calls.length, 3)
})
