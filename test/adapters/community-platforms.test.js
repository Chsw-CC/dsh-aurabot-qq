import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { tempV2Dir } from '../helpers/v2-data.js'
import { sessionFile, writeSession } from '../../packages/adapters/bilibili/src/session.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { h } from '../../src/core/message/element/element.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { roomKey, targetOfRoom } from '../../src/core/bot/room.ts'
import { MessagingBot } from '../../packages/adapters/messaging.ts'
import { apply as bilibili } from '../../packages/adapters/bilibili/src/plugin.ts'
import { startBiliQr } from '../../packages/adapters/bilibili/src/qr.ts'
import { qqScanSessions } from '../../packages/adapters/qq/qq-official/src/qr.ts'
import { setTimeout as delay } from 'node:timers/promises'

test('Yunhu webhook dispatches private and group messages and encodes A2UI audio', async (t) => {
  const { apply } = await import('../../packages/adapters/yunhu/src/plugin.ts')
  const incoming = [],
    outgoing = []
  let handler, bot
  const stop = new AbortController()
  t.after(() => stop.abort())
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (new URL(input).pathname.endsWith('/bot/info'))
      return Response.json({ code: 1, data: { botId: 'self', nickname: 'bot' } })
    outgoing.push(JSON.parse(init.body))
    return Response.json({ code: 1, data: { messageInfo: { msgId: 'receipt' } } })
  })
  const ctx = {
    on() {},
    instanceId: 'instance',
    server: {
      post(path, fn) {
        assert.equal(path, '/yunhu')
        handler = fn
        return () => {
          handler = undefined
        }
      },
      body: (req) => req.body,
      query: (req) => req.query,
    },
    async adapter(spec) {
      bot = await spec.connect({}, { signal: stop.signal, emitMessage: (m) => incoming.push(m) })
    },
  }
  await apply(ctx, {
    type: 'webhook',
    path: '/yunhu',
    webhookKey: 'test',
    token: 'test',
    endpoint: 'https://example.com',
    uploadTimeout: 5,
  })
  for (const type of ['bot', 'group'])
    await handler({
      query: { key: 'test' },
      body: {
        header: { eventType: 'message.receive.normal' },
        event: {
          message: { chatType: type, content: { text: 'hello' }, msgId: 'x' },
          sender: { senderId: 'user' },
          chat: { chatId: 'group-id' },
        },
      },
    })
  assert.deepEqual(
    incoming.map((m) => [m.type, m.channelId]),
    [
      ['private', 'user'],
      ['group', 'group-id'],
    ],
  )
  await bot.sendPrivateMessage('user', h.voice('https://example.com/voice.mp3'))
  assert.equal(outgoing[0].recvType, 'user')
  assert.equal(outgoing[0].contentType, 'a2ui')
  assert.match(outgoing[0].content.text, /AudioPlayer/)
  stop.abort()
  assert.equal(handler, undefined)
})

test('IIROSE native room and private messages map to separate targets', async (t) => {
  const { apply } = await import('../../packages/adapters/iirose/src/plugin.ts')
  const stop = new AbortController()
  t.after(() => stop.abort())
  let socket, bot
  const sent = [],
    incoming = []
  class MockSocket {
    readyState = 1
    constructor() {
      socket = this
      queueMicrotask(() => this.onopen())
    }
    send(data) {
      const text = Buffer.from(data).toString()
      if (text.startsWith('*')) queueMicrotask(() => this.onmessage({ data: Buffer.from('%*"welcome') }))
      else sent.push(JSON.parse(text))
    }
    close() {
      this.readyState = 3
      this.onclose?.()
    }
  }
  const original = globalThis.WebSocket
  globalThis.WebSocket = MockSocket
  t.after(() => { globalThis.WebSocket = original })
  const ctx = {
    instanceId: 'instance',
    on() {},
    async adapter(spec) {
      bot = await spec.connect({}, { signal: stop.signal, emitMessage: (m) => incoming.push(m) })
    },
  }
  await apply(ctx, {
    usename: 'example',
    roomId: 'room',
    uid: 'self',
    password: 'synthetic',
    color: '#123456',
    loginRequestTimeout: 2,
    maxRetryInterval: 1,
    sessionCacheSize: 50,
  })
  const receive = (text) => socket.onmessage({ data: Buffer.from(text) })
  receive('"1>avatar>U>public>4>5>6>7>alice>9>10')
  receive('""1>bob>B>avatar>private>5>6>7>0>9>11')
  assert.deepEqual(
    incoming.map((m) => [m.type, m.channelId, m.content]),
    [
      ['group', 'room', 'public'],
      ['private', 'bob', 'private'],
    ],
  )
  assert.equal((await bot.getMessage('bob', '11')).content, 'private')
  await bot.sendMessage('room', 'hello')
  await bot.sendPrivateMessage('bob', 'hi')
  assert.deepEqual(
    sent.map((m) => [m.g, m.m]),
    [
      [undefined, 'hello'],
      ['bob', 'hi'],
    ],
  )
})

test('native channel IDs survive session storage and outbound delivery', async () => {
  let destination
  const bot = new MessagingBot('github', 'instance', 'self', 'robot', ['text'], async (id) => {
    destination = id
  })
  const api = wrapAdapterBot(bot, { allowed: () => true, log() {} })
  for (const id of [
    'discussion:owner/repo#27',
    'pull_request:owner/repo#28',
    'issue:修复/%23',
    'private:123',
    '123',
  ]) {
    const target = { platform: 'github', botId: 'instance', type: 'channel', id }
    assert.deepEqual(targetOfRoom(roomKey(target)), target)
    await api.sendMessage(id, 'test')
    assert.equal(destination, id)
  }
})

test('Bilibili QR session delivers credentials only to the matching server-side wizard', async (t) => {
  const result = (data) => Response.json({ code: 0, data })
  t.mock.method(globalThis, 'fetch', async (url) =>
    String(url).endsWith('generate')
      ? result({ url: 'https://example.com/scan', qrcode_key: 'ticket' })
      : result({ code: 0, url: 'https://example.com/?DedeUserID=42&SESSDATA=a%252Cb&bili_jct=csrf' }),
  )
  const scans = qqScanSessions(startBiliQr)
  t.after(() => scans.dispose())
  const wizard = 'a'.repeat(32)
  const id = scans.start(wizard, async (ticket) => {
    assert.equal(scans.credentials(ticket, 'wrong'), undefined)
    assert.match(scans.credentials(ticket, wizard).clientSecret, /SESSDATA=a%2Cb/)
    return { ok: true, instance: 'test' }
  })
  for (let i = 0; i < 80 && !scans.status(id).instance; i++) await delay(50)
  assert.equal(scans.status(id).instance, 'test')
  assert.equal(scans.credentials(id, wizard), undefined)
  assert.doesNotMatch(JSON.stringify(scans.status(id)), /SESSDATA|bili_jct|csrf/)
})

test('Bilibili DM polling, filtering and sending work while comment feeds are rate limited', async (t) => {
  const incoming = [],
    outgoing = []
  let resolvePage
  const delivered = new Promise((resolve) => {
    resolvePage = resolve
  })
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input)
    const ok = (data) => Response.json({ code: 0, data })
    if (url.pathname.endsWith('/nav'))
      return ok({
        isLogin: true,
        mid: 42,
        uname: '测试',
        wbi_img: { img_url: 'https://img/a.png', sub_url: 'https://img/b.png' },
      })
    if (url.pathname.startsWith('/x/msgfeed/')) return new Response('', { status: 429, headers: { 'retry-after': '60' } })
    if (url.pathname.endsWith('/new_sessions'))
      return ok({
        session_list: [
          { session_type: 1, talker_id: 777, unread_count: 1, max_seqno: 1 },
          { session_type: 2, talker_id: 555, unread_count: 1, max_seqno: 1 },
          { session_type: 1, talker_id: 123, unread_count: 1, max_seqno: 2, session_ts: Date.now() * 1000 },
        ],
      })
    if (url.pathname.endsWith('/fetch_session_msgs')) {
      assert.equal(url.searchParams.get('talker_id'), '123')
      return new Response(
        '{"code":0,"data":{"messages":[{"msg_key":1234567890123456789,"msg_seqno":1,"msg_type":1,"timestamp":1,"sender_uid":123,"receiver_id":42,"content":"{\\"content\\":\\"hello\\"}"}]}}',
      )
    }
    if (url.pathname.endsWith('/upload_bfs')) {
      assert.equal(await options.body.get('file_up').text(), 'image')
      return ok({ image_url: 'https://img/result.png', image_width: 1, image_height: 1 })
    }
    assert.match(url.pathname, /send_msg$/)
    assert.match(url.searchParams.get('w_rid'), /^[a-f0-9]{32}$/)
    assert.equal(options.body.get('msg[receiver_id]'), '123')
    outgoing.push(JSON.parse(options.body.get('msg[content]')))
    return ok({ msg_key: 'receipt' })
  })
  const stop = new AbortController()
  t.after(() => stop.abort())
  let bot
  const root = tempV2Dir(join(tmpdir(), 'aurabot-bili-session-'))
  writeSession(sessionFile(root, '42'), 'bili_jct=csrf')
  await bilibili(
    {
      instanceId: 'test',
      dataDir: (...parts) => join(root, ...parts),
      on() {},
      async adapter(spec) {
        bot = await spec.connect(
          {},
          {
            signal: stop.signal,
            emitMessage(m) {
              incoming.push(m)
              resolvePage()
            },
          },
        )
      },
    },
    {
      selfId: '42',
      nestedblocked: { blockedUids: [{ uid: '777' }] },
      requestTimeout: 3000,
      pollInterval: 60000,
      maxCacheSize: 100,
      ignoreOfflineMessages: false,
    },
  )
  await Promise.race([
    delivered,
    delay(1000, null, { ref: false }).then(() => {
      throw Error('no message')
    }),
  ])
  assert.equal(incoming.length, 1)
  assert.equal(incoming[0].channelId, '123')
  assert.equal(incoming[0].messageId, '1234567890123456789')
  const wrapped = wrapAdapterBot(bot, {
    allowed: () => true,
    log() {},
    speak: () => assert.fail('unexpected TTS'),
  })
  await wrapped.sendMessage('private:123', [
    h('voice', {}, [h.text('你好')]),
    h.image('data:image/png;base64,aW1hZ2U='),
  ])
  assert.equal(outgoing[0].content, '你好')
  assert.equal(outgoing[1].url, 'https://img/result.png')
  await assert.rejects(() => wrapped.sendMessage('group:123', 'test'), /UID/)
})
