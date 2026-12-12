import { videoComments } from '../../packages/modules/bilibili/comments.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tempV2Dir } from '../helpers/v2-data.js'
import { commentChannel, parseResponse } from '../../packages/adapters/bilibili/src/comments.ts'
import { apply } from '../../packages/adapters/bilibili/src/plugin.ts'
import { accountFile, writeSession } from '../../packages/modules/bilibili/session.ts'
import { createBilibiliService } from '../../packages/modules/bilibili/service.ts'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { createHub } from '../../packages/modules/chat/index.ts'
import { normalize } from '../../src/core/config/index.ts'
import { createTurnQueue } from '../../packages/modules/chat/turn/queue.ts'
import { createOutbound } from '../../packages/modules/chat/delivery/outbound.ts'
import { parseInbound } from '../../packages/modules/chat/events/parse.ts'
import { createQuoteResolver } from '../../packages/modules/chat/format/quote.ts'
import {
  acceptsInbound,
  defaultInboundAccess,
} from '../../src/chat/inbound/filter/global-access.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { inboundSession } from '../../src/core/pipeline/session.ts'
import { h } from '../../src/core/message/element/element.ts'

const fixture = () =>
  parseResponse(readFileSync(new URL('./fixtures/bilibili-comments.json', import.meta.url), 'utf8'))
const videoA = 'BV:BV1xx411c7mD'
const videoB = 'BV:BV1yy411c7mE'
const largeId = '90071992547409937'
const complete = (items) => ({ cursor: { is_end: true }, items })

async function until(check) {
  const deadline = Date.now() + 3000
  while (!check()) {
    if (Date.now() >= deadline) assert.fail('timed out waiting for the mocked adapter')
    await delay(5)
  }
}

function platform() {
  const data = fixture(),
    posts = [],
    paths = []
  const state = { data, posts, paths, response: () => ({ rpid_str: String(600 + posts.length) }) }
  state.request = async (input, body) => {
    const url = new URL(input),
      path = url.pathname,
      q = url.searchParams
    paths.push(path)
    if (path.endsWith('/nav')) return { isLogin: true, mid: 42, uname: '机器人' }
    if (path.endsWith('/new_sessions')) return { session_list: [] }
    if (path.includes('/msgfeed/')) return data[path.split('/').pop()]
    if (path.endsWith('/view')) {
      if (q.get('bvid') === videoA.slice(3)) return { bvid: videoA.slice(3), aid: 11 }
      assert.equal(q.get('aid'), '12')
      return { bvid: videoB.slice(3) }
    }
    if (path.endsWith('/reply/reply')) {
      const [root, ...replies] = data.threads[q.get('root')] || []
      if (root) assert.equal(q.get('oid'), String(root.oid))
      assert.equal(q.get('type'), '1')
      return { root, replies, page: { size: 20, count: replies.length } }
    }
    assert.equal(path, '/x/v2/reply/add')
    assert.equal(body.get('type'), '1')
    assert.ok(body.get('csrf'))
    const { oid, root, parent, message } = Object.fromEntries(body)
    posts.push([oid, root, parent, message])
    return state.response()
  }
  return state
}

async function connect(t, p) {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-bili-comments-'))
  writeSession(accountFile('42', dir), 'bili_jct=test')
  const ctrl = new AbortController(),
    events = []
  t.after(() => ctrl.abort())
  t.mock.method(globalThis, 'fetch', async (input, init) =>
    Response.json({ code: 0, data: await p.request(input, init.body) }),
  )
  const serviceStop = new AbortController()
  t.after(() => serviceStop.abort())
  const service = createBilibiliService({ signal: serviceStop.signal }, dir)
  let bot, disconnect
  await apply(
    {
      require: () => service,
      instanceId: 'A',
      on() {},
      dataDir: (...parts) => join(dir, ...parts),
      async adapter(spec) {
        const raw = await spec.connect(
          {},
          { signal: ctrl.signal, emitMessage: (event) => events.push(event) },
        )
        disconnect = () => spec.disconnect(raw)
        bot = wrapAdapterBot(raw, { allowed: () => true, log() {} })
      },
    },
    { selfId: '42', requestTimeout: 3000, pollInterval: 60000, ignoreOfflineMessages: false },
  )
  await until(() => events.length >= 4)
  return { bot, events, disconnect, service }
}

test('适配器断开后同一账号仍可发一级评论和回复未接收的楼层', async t => {
  const p = platform()
  const { disconnect, service } = await connect(t, p)
  const account = service.account('42')
  await disconnect()
  p.data.threads['101'].push({ oid: 11, type: 1, root: 101, parent: 101, rpid: '777' })
  const bvid = videoA.slice(3)
  assert.equal((await account.comments.create({ bvid, text: '一级' })).rpid, '601')
  assert.equal((await account.comments.reply({ bvid, rootRpid: '101', parentRpid: '777', text: '楼中楼' })).rpid, '602')
  assert.deepEqual(p.posts, [['11', '0', '0', '一级'], ['11', '101', '777', '楼中楼']])
})

test('01–04 视频频道、真实提及、直接父作者、私信与账号名单', async (t) => {
  const p = platform()
  const { bot, events } = await connect(t, p)
  assert.equal(bot.supports('image', 'private'), true)
  assert.equal(bot.supports('image', 'channel'), false)
  assert.equal(bot.supports('quote', 'private'), false)
  assert.equal(bot.supports('quote', 'channel'), true)
  assert.deepEqual(events.map((e) => e.messageId).sort(), ['101', '205', '206', largeId].sort())
  for (const e of events) {
    assert.equal(e.channelId, e.messageId === largeId ? videoB : videoA)
    assert.equal(e.type, 'channel')
    assert.equal(e.userId, '73')
    assert.equal(e.timestamp, 1700000020000)
    assert.equal(e.elements.at(-1).attrs.content, e.content)
    assert.equal(
      e.elements.some((el) => el.type === 'at' && el.attrs.id === '42'),
      e.messageId !== '205',
    )
  }
  const reply = events.find((e) => e.messageId === '205')
  assert.equal(reply.content, '请继续')
  assert.equal(reply.elements[0].attrs.id, '180')
  assert.equal(reply.elements[0].children[0].attrs.id, '42')
  const parsed = parseInbound(inboundSession(bot, reply))
  assert.equal(parsed.mentioned, false)
  const media = { quotes: new Map() }
  const resolver = createQuoteResolver({
    currentMedia: () => media,
    bot: () => bot,
    selfId: () => bot.selfId,
    log: console,
    historyVisible: () => true,
  })
  assert.equal((await resolver.info(parsed.replyId, parsed)).isBot, true)
  const rule = (id) => ({ platform: 'bilibili', botId: 'A', id })
  const policy = {
    ...defaultInboundAccess,
    groups: [rule('BV:*')],
    blacklistEnabled: true,
    blockedGroups: [rule(videoA)],
  }
  assert.equal(acceptsInbound(policy, bot, reply), false)
  assert.equal(acceptsInbound(policy, bot, { ...reply, channelId: videoB }), true)
  assert.equal(
    acceptsInbound(policy, { platform: 'bilibili', id: 'B' }, { ...reply, channelId: videoB }),
    false,
  )
  assert.equal(acceptsInbound(policy, bot, { ...reply, type: 'private', channelId: '73' }), false)
  for (const mid of ['101', largeId]) {
    assert.ok(
      (
        await inboundSession(
          bot,
          events.find((e) => e.messageId === mid),
        ).send('命令回执')
      ).length,
    )
  }
  assert.deepEqual(
    p.posts.map((x) => x.slice(0, 3)),
    [
      ['11', '101', '101'],
      ['12', '301', largeId],
    ],
  )
})

test('05 命令延迟、同一人连发、聊天分段和显式引用保留各自的直接父目标', async (t) => {
  const p = platform(),
    { bot, events } = await connect(t, p)
  const sessions = ['205', '206', '101'].map((mid) =>
    inboundSession(
      bot,
      events.find((e) => e.messageId === mid),
    ),
  )
  for (const s of [...sessions].reverse()) await s.send('延迟' + s.id)
  assert.deepEqual(
    p.posts.map((x) => x[2]),
    ['101', '206', '205'],
  )
  const outputScope = new AsyncLocalStorage()
  const outbound = createOutbound({
    getConfig: () => ({ enabled: true, debug: true }),
    log: console,
    bot: () => bot,
    isDisposed: () => false,
    outputScope,
    groupChatAllowed: () => true,
    cleaningFor: () => ({}),
    sentIds: new Set(),
    bump() {},
    wantsOutbound: () => false,
    settleOutbound() {},
  })
  const busy = new Map(),
    tokens = [],
    groupRefs = new Map()
  const queue = createTurnQueue({
    getConfig: () => ({}),
    log: console,
    isDisposed: () => false,
    turnGuard: {
      busy,
      pending: new Map(),
      busyTurns: new Map(),
      busySessions: new Map(),
      running: new Map(),
      isBusy: (key) => busy.has(key),
      clearRunning() {},
      turnSignature: (key) => key,
      RANK: {},
      groupChatAllowed: () => true,
    },
    groups: {
      groupRefs,
      groupEngagedRun: new Map(),
      groupInterjects: new Map(),
      groupMusts: new Map(),
    },
    stats: { bump() {} },
    lastSpeaker: new Map(),
    groupPrompt: async () => ({ speakers: [], text: '', images: [], archiveMessages: [] }),
    pushToSession: async (chat, content, first, opts) => {
      tokens.push(opts.turnToken)
    },
  })
  const chatId = parseInbound(sessions[0]).chatId
  for (const s of sessions)
    queue.enqueue({ chatId, kind: 'group', replyTo: s.id }, [], s.userId, false, 'engaged', {
      messageId: s.id,
    })
  for (const [i, s] of sessions.entries()) {
    await until(() => tokens.length === i + 1)
    const token = tokens[i]
    assert.equal(token.replyTo, s.id)
    await outputScope.run({ chatId, replyToken: token, incomingReply: true, sent: 0 }, async () => {
      for (const text of ['第一段', '第二段'])
        await outbound.sendSegments(chatId, [h.text(text)], text, { throwOnError: true })
      if (!i)
        await outbound.sendSegments(
          chatId,
          [...outbound.quote(chatId, '101'), h.text('显式指定')],
          '',
          {
            throwOnError: true,
          },
        )
    })
    queue.release(chatId, token)
  }
  assert.deepEqual(
    p.posts.slice(3).map((x) => [x[1], x[2]]),
    ['205', '205', '101', '206', '206', '101', '101'].map((parent) => ['101', parent]),
  )
})

test('聊天模块从真实 Session 到评论接口，纯回复和同一用户后续提及各出两段', async (t) => {
  const p = platform(),
    { events, bot } = await connect(t, p)
  const root = tempV2Dir(join(tmpdir(), 'bili-chat-'))
  const before = [process.env.AURABOT_DATA_DIR, process.env.AURABOT_WORKSPACE]
  process.env.AURABOT_DATA_DIR = root
  process.env.AURABOT_WORKSPACE = join(root, 'workspace')
  const scope = { platform: 'bilibili', botId: 'A' }
  const cfg = normalize({
    enabled: true,
    setupDone: true,
    inboundAccess: { ...defaultInboundAccess, groups: [{ ...scope, id: 'BV:*' }] },
    merge: { enabled: false },
    voice: { enabled: false },
    stickers: { enabled: false },
  })
  const logs = []
  const log = (...args) => logs.push(args.join(' '))
  let release,
    turns = 0
  const hold = new Promise((resolve) => {
    release = resolve
  })
  const fake = createFakeDsh({
    brain: async () => {
      const n = ++turns
      if (n === 1) await hold
      return '<message>回答' + n + '甲</message><message>回答' + n + '乙</message>'
    },
  })
  const hub = createHub({
    scope,
    bot: () => bot,
    dsh: fake.ctx,
    getConfig: () => cfg,
    log: { info: log, debug: log, warn: log, error: log },
  })
  fake.ctx.on('session/event', hub.onSessionEvent)
  t.after(() => {
    release()
    hub.dispose()
    fake.dispose()
    for (const [i, key] of ['AURABOT_DATA_DIR', 'AURABOT_WORKSPACE'].entries()) {
      if (before[i] === undefined) delete process.env[key]
      else process.env[key] = before[i]
    }
  })
  const chat = (id) =>
    hub.onMessage(
      inboundSession(
        bot,
        events.find((e) => e.messageId === id),
      ),
    )
  try {
    await chat('205')
    await until(() => turns === 1)
    await chat('206')
    release()
    await until(() => p.posts.length >= 4)
    assert.deepEqual(
      p.posts.map((row) => row.slice(1)),
      [
        ['101', '205', '回答1甲'],
        ['101', '205', '回答1乙'],
        ['101', '206', '回答2甲'],
        ['101', '206', '回答2乙'],
      ],
    )
  } catch (error) {
    throw Error(error.message + '\n' + logs.join('\n'), { cause: error })
  }
})

test('06 翻页重试、相同时间戳、合并通知、重启去重与离线开关', async (t) => {
  const p = platform(),
    seen = [],
    cursors = [],
    logs = []
  const file = join(tempV2Dir(join(tmpdir(), 'bili-cursor-')), 'comments.sqlite')
  let fail = true,
    handled = 0,
    retry = false
  const run = (ignoreOffline = false) => {
    const ctrl = new AbortController()
    t.after(() => ctrl.abort())
    const adapter = commentChannel({
      file,
      uid: '42',
      signal: ctrl.signal,
      ignoreOffline,
      interval: 10,
      runtime: { emitMessage: (e) => seen.push(e.messageId), log: (m) => logs.push(m) },
      api: videoComments(
        async (input, body) => {
          const url = new URL(input)
          if (!url.pathname.includes('/msgfeed/')) return p.request(input, body)
          const cursor = url.searchParams.get('id')
          cursors.push(cursor)
          if (!cursor)
            return {
              items: [p.data.at.items[0]],
              cursor: { is_end: false, time: 1700000030, id: largeId },
            }
          assert.equal(url.searchParams.get('at_time'), '1700000030')
          assert.equal(cursor, largeId)
          if (fail || retry) {
            retry = false
            throw Error('temporary read failure')
          }
          handled++
          return complete([
            { at_time: 1700000030, items: [p.data.at.items[0], p.data.at.items[1]] },
          ])
        },
        'test',
        ctrl.signal,
      ),
    })
    const task = adapter.poll('at')
    return async () => {
      ctrl.abort()
      await task
    }
  }
  let stop = run()
  await until(() => logs.length > 0)
  await stop()
  assert.deepEqual(seen, ['101'])
  fail = false
  retry = true
  const boundary = cursors.length
  stop = run()
  await until(() => handled >= 2)
  await stop()
  assert.deepEqual(cursors.slice(boundary, boundary + 2), [largeId, largeId])
  assert.deepEqual(seen, ['101', largeId])
  const before = cursors.length
  p.data.at.items[0] = p.data.at.items[2]
  stop = run(true)
  await until(() => cursors.length > before)
  await stop()
  assert.equal(cursors[before], null)
  assert.deepEqual(seen, ['101', largeId])
})

test('07 删除、缺失、跨视频和跨账号目标，以及平台拒绝、超时和回执缺失', async (t) => {
  const p = platform(),
    { bot } = await connect(t, p)
  for (const [channel, id] of [
    [videoA, undefined],
    [videoA, '999'],
    [videoB, '205'],
  ])
    await assert.rejects(bot.sendMessage(channel, '取消', { replyTo: id }), /目标评论/)
  const ctrl = new AbortController()
  t.after(() => ctrl.abort())
  const other = commentChannel({
    uid: '43',
    file: ':memory:',
    signal: ctrl.signal,
    api: videoComments(p.request, 'test', ctrl.signal),
    runtime: {},
    ignoreOffline: false,
    interval: 1000,
  })
  await assert.rejects(other.send(videoA, [h.text('取消')], '205'), /目标评论/)
  p.data.threads['101'] = p.data.threads['101'].filter((r) => String(r.rpid) !== '205')
  await assert.rejects(bot.sendMessage(videoA, '取消', { replyTo: '205' }), /已删除/)
  assert.equal(p.posts.length, 0)
  p.response = () => {
    throw Error('socket closed after write')
  }
  await assert.rejects(bot.sendMessage(videoA, '超时', { replyTo: '101' }), /结果未知/)
  p.response = () => ({})
  await assert.rejects(bot.sendMessage(videoA, '无回执', { replyTo: '101' }), /未返回新评论 ID/)
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const data = await p.request(input, init.body)
    return Response.json({ code: init.body ? -403 : 0, data })
  })
  await assert.rejects(bot.sendMessage(videoA, '平台拒绝', { replyTo: '101' }), /-403/)
  assert.deepEqual(
    p.posts.map((x) => x[2]),
    ['101', '101', '101'],
  )
})
