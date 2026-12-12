import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import { startAdapter } from '../../src/core/bot/adapter/contract.ts'
import { BotRegistry } from '../../src/core/bot/instance/registry.ts'
import { normalize } from '../../src/core/config/state/normalize.ts'
import { LEGACY_SATORI_PLATFORMS } from '../../src/core/config/state/satori-platform.ts'
import { satoriAdapter } from '../../packages/adapters/satori/src/index.ts'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function frame(text) {
  const payload = Buffer.from(text, 'utf8')
  let header
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length])
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(payload.length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(payload.length), 2)
  }
  return Buffer.concat([header, payload])
}

function decodeFrames(buffer) {
  const frames = []
  let cursor = 0
  while (cursor + 2 <= buffer.length) {
    const first = buffer[cursor]
    const second = buffer[cursor + 1]
    const opcode = first & 0x0f
    const masked = (second & 0x80) === 0x80
    let length = second & 0x7f
    let offset = cursor + 2
    if (length === 126) {
      if (offset + 2 > buffer.length) break
      length = buffer.readUInt16BE(offset)
      offset += 2
    } else if (length === 127) {
      if (offset + 8 > buffer.length) break
      length = Number(buffer.readBigUInt64BE(offset))
      offset += 8
    }
    const maskLength = masked ? 4 : 0
    if (offset + maskLength + length > buffer.length) break
    const mask = masked ? buffer.subarray(offset, offset + 4) : null
    offset += maskLength
    const payload = Buffer.from(buffer.subarray(offset, offset + length))
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
    frames.push({ opcode, text: payload.toString('utf8') })
    cursor = offset + length
  }
  return { frames, rest: buffer.subarray(cursor) }
}

async function startSatoriServer(loginPlatform = 'discord', status = 1, features) {
  const state = {
    socket: null,
    token: '',
    identifySn: undefined,
    directs: [],
    histories: [],
    requests: [],
    posts: [],
    closed: false,
  }

  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      let body = {}
      try {
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      } catch {
        body = {}
      }
      if (req.method === 'POST' && req.url === '/v1/user.channel.create') {
        state.directs.push(body.user_id)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify(
            body.user_id === 'fresh' ? { id: 'opaque-7', type: 1 } : { id: 'public', type: 0 },
          ),
        )
        return
      }
      state.requests.push({ url: req.url, body, account: req.headers['satori-user-id'] })
      if (req.url === '/v1/guild.role.update' || req.url === '/v1/message.update') {
        res.writeHead(body.message_id === 'denied' ? 403 : 200)
        return res.end('{}')
      }
      if (req.url === '/v1/friend.list') {
        return res.end(
          JSON.stringify(
            body.next ? { data: [{ id: 'b' }] } : { data: [{ id: 'a' }], next: 'page2' },
          ),
        )
      }
      if (req.url.startsWith('/v1/internal/'))
        return res.end(JSON.stringify({ data: 12, status: 'ok' }))
      if (req.method === 'POST' && req.url === '/v1/message.list') {
        state.histories.push(body.channel_id)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            data: [{ id: 'recording', user: { id: 'fresh' }, content: '<text>历史</text>' }],
          }),
        )
        return
      }
      if (req.method === 'POST' && req.url === '/v1/message.create') {
        state.posts.push({ headers: req.headers, body })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: { id: `sent-${state.posts.length}` } }))
        return
      }
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 404, message: 'not found' } }))
    })
  })

  server.on('upgrade', (req, socket) => {
    const key = String(req.headers['sec-websocket-key'] || '')
    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    state.socket = socket
    let pending = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk])
      const { frames, rest } = decodeFrames(pending)
      pending = rest
      for (const item of frames) {
        if (item.opcode === 0x8) {
          state.closed = true
          socket.end()
          continue
        }
        let packet = null
        try {
          packet = JSON.parse(item.text)
        } catch {
          continue
        }
        if (packet.op === 3) {
          state.token = String(packet.body?.token ?? '')
          state.identifySn = packet.body?.sn
          socket.write(
            frame(
              JSON.stringify({
                op: 4,
                body: {
                  logins: [
                    {
                      user: { id: '42', name: 'Satori Bot' },
                      platform: loginPlatform,
                      status,
                      features,
                    },
                  ],
                },
              }),
            ),
          )
        } else if (packet.op === 1) {
          socket.write(frame(JSON.stringify({ op: 2 })))
        }
      }
    })
    socket.on('error', () => {})
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    endpoint: `http://127.0.0.1:${port}`,
    state,
    pushEvent(event) {
      state.socket.write(frame(JSON.stringify({ op: 0, body: event })))
    },
    async close() {
      if (state.closing) return
      state.closing = true

      state.socket?.destroy()
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

async function waitFor(check, timeoutMs = 2000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('等待超时')
}

test('Satori 适配器：真连服务端、收事件、发消息、断开', async (t) => {
  const server = await startSatoriServer()
  let handle = null

  t.after(async () => {
    await handle?.dispose().catch(() => {})
    await server.close()
  })
  const registry = new BotRegistry()
  const inbound = []
  const online = []
  registry.on('online', (bot) => online.push(bot.id))

  handle = await startAdapter(
    registry,
    satoriAdapter(),
    { endpoint: server.endpoint, token: 'secret-token', platform: 'discord' },
    {
      platform: 'discord',
      log: () => {},
      emitMessage: (message) => inbound.push(message),
    },
  )

  assert.equal(handle.bot.id, '42')
  assert.equal(handle.bot.platform, 'discord')
  assert.equal(handle.bot.status, 'online')
  assert.equal(handle.bot.replyElements, undefined)
  assert.equal(server.state.token, 'secret-token')
  assert.deepEqual(online, ['42'])
  assert.equal(registry.get('42'), handle.bot)

  server.pushEvent({
    type: 'message-created',
    login: { platform: 'discord', user: { id: 'other' } },
    channel: { id: 'foreign' },
    user: { id: 'u' },
    message: { id: 'wrong', content: '不可投递' },
  })
  server.pushEvent({
    sn: 1,
    type: 'message-created',
    timestamp: 1_700_000_000_000,
    message: { id: 'm1', content: '<text>你好</text>' },
    channel: { id: 'chan-1', type: 0 },
    guild: { id: 'guild-1' },
    user: { id: 'u1', name: '小明' },
  })
  const message = await waitFor(() => inbound[0])
  assert.equal(message.type, 'group')
  assert.equal(message.channelId, 'chan-1')
  assert.equal(message.content, '你好')
  assert.equal(message.guildId, 'guild-1')

  await handle.bot.sendMessage('chan-1', '收到啦')
  const post = await waitFor(() => server.state.posts[0])
  assert.equal(post.headers.authorization, 'Bearer secret-token')
  assert.equal(post.headers['satori-platform'], 'discord')
  assert.equal(post.headers['satori-user-id'], '42')
  assert.equal(post.body.channel_id, 'chan-1')
  assert.equal(post.body.content, '收到啦')

  await assert.rejects(() => handle.bot.sendPrivateMessage('nobody', '在吗'), /直聊频道/)

  server.pushEvent({
    sn: 2,
    type: 'message-created',
    message: { id: 'm2', content: '<text>私聊</text>' },
    channel: { id: 'dm-9', type: 1 },
    user: { id: 'u9', name: '小红' },
  })
  await waitFor(() => inbound[1])
  await handle.bot.sendPrivateMessage('u9', '收到')
  const dm = await waitFor(() => server.state.posts[1])
  assert.equal(dm.body.channel_id, 'dm-9')
  const history = await handle.bot.getMessageList('fresh', {
    address: 'user',
    channelType: 'private',
  })
  assert.equal(history[0].channelId, 'opaque-7')
  await handle.bot.getMessageList('u9', { address: 'user' })
  await handle.bot.getMessageList('actual-dm-channel', { channelType: 'private' })
  await handle.bot.getMessageList('fresh', { channelType: 'group' })
  assert.deepEqual(server.state.histories, ['opaque-7', 'dm-9', 'actual-dm-channel', 'fresh'])
  await handle.bot.sendPrivateMessage('fresh', '首次联系')
  await handle.bot.sendPrivateMessage('fresh', '再次联系')
  assert.deepEqual(server.state.directs, ['nobody', 'fresh'])
  assert.deepEqual(
    server.state.posts.slice(2).map((p) => p.body.channel_id),
    ['opaque-7', 'opaque-7'],
  )

  assert.equal(handle.bot.supports('button'), true)
  await handle.bot.sendMessage('chan-1', '<img src="base64://iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"/>')
  assert.equal(
    server.state.posts.at(-1).body.content,
    '<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"/>',
  )

  await handle.dispose()
  await waitFor(() => server.state.closed)
  assert.equal(registry.get('42'), undefined)
  await server.close()
})

test('QQ 经 Satori 接入时使用 OneBot 的登录标识，HTTP 仍使用服务端原始平台名', async (t) => {
  const server = await startSatoriServer('onebot')
  let handle
  t.after(async () => {
    await handle?.dispose()
    await server.close()
  })
  handle = await startAdapter(
    new BotRegistry(),
    satoriAdapter(),
    { endpoint: server.endpoint, platform: 'qq' },
    {
      platform: 'qq',
      log() {},
      emitMessage() {},
    },
  )
  assert.equal(handle.bot.platform, 'qq')
  assert.equal(handle.bot.status, 'online')
  assert.equal(handle.bot.replyElements, undefined)
  await handle.bot.sendMessage('group', '前<b><onebot:poke/></b><poke/>后')
  assert.doesNotMatch(server.state.posts.at(-1).body.content, /poke/)
  assert.equal((await handle.bot.sendMessage('group', '<onebot:poke/>')).skipped, true)
  assert.equal(server.state.posts.length, 1)
  assert.equal(server.state.posts.at(-1).headers['satori-platform'], 'onebot')
})

test('通用 Satori 的登录即使自报 sandbox，上线后也不声明沙盒 Markdown', async (t) => {
  const loginPlatform = 'sandbox'
  const server = await startSatoriServer(loginPlatform, 0)
  let handle
  t.after(async () => {
    await handle?.dispose()
    await server.close()
  })
  const received = []
  handle = await startAdapter(
    new BotRegistry(),
    satoriAdapter(),
    {
      endpoint: server.endpoint,
      platform: 'satori',
      loginPlatform,
      selfId: '42',
    },
    { platform: 'satori', log() {}, emitMessage: (message) => received.push(message) },
  )
  assert.equal(handle.bot.status, 'offline')
  assert.equal(handle.bot.replyElements, undefined)
  const event = {
    type: 'message-created',
    user: { id: 'Alice' },
    channel: { id: '@Alice', type: 1 },
    message: { id: 'm', content: 'ping' },
  }
  server.pushEvent({ ...event, login: { platform: 'onebot', user: { id: '42' } } })
  server.pushEvent({ ...event, login: { platform: loginPlatform, user: { id: '42' } } })
  await waitFor(() => received.length)
  assert.equal(received.length, 1)
  assert.equal(handle.bot.status, 'online')
  assert.equal(handle.bot.replyElements, undefined)
  await handle.bot.sendPrivateMessage('Alice', 'pong <&>')
  const post = server.state.posts.at(-1)
  assert.equal(post.headers['satori-platform'], loginPlatform)
  assert.deepEqual(post.body, { channel_id: '@Alice', content: 'pong &lt;&amp;&gt;' })
  server.pushEvent({
    type: 'login-removed',
    login: { platform: loginPlatform, user: { id: '42' } },
  })
  await waitFor(() => handle.bot.status === 'offline')
  assert.equal(handle.bot.replyElements, undefined)
})

test('旧 Satori 配置迁移后可以用原账号连接网关', async (t) => {
  const server = await startSatoriServer('discord')
  let handle
  t.after(async () => {
    await handle?.dispose()
    await server.close()
  })
  for (const alias of LEGACY_SATORI_PLATFORMS) {
    const cfg = normalize({
      ext: { 'adapter-satori': { endpoint: server.endpoint, platform: alias } },
    })
    const settings = cfg.ext['adapter-satori']
    assert.equal(settings.platform, 'satori')
    handle = await startAdapter(new BotRegistry(), satoriAdapter(), settings, {
      platform: settings.platform,
      log() {},
      emitMessage() {},
    })
    assert.equal(handle.bot.status, 'online')
    assert.equal(handle.bot.selfId, '42')
    await handle.dispose()
    handle = null
  }
})

test('Satori READY and live capability updates govern real HTTP calls per login', async (t) => {
  const server = await startSatoriServer('discord', 1, [
    'message.create',
    'message.update',
    'friend.list',
    'guild.role.update',
  ])
  const errors = []
  let handle
  t.after(async () => {
    await handle?.dispose()
    await server.close()
  })
  const extensions = {
    'gateway:card': { description: '卡片', example: '<message><gateway:card/></message>' },
  }
  handle = await startAdapter(
    new BotRegistry(),
    satoriAdapter(undefined, undefined, extensions),
    { endpoint: server.endpoint, platform: 'discord' },
    { platform: 'discord', emitMessage() {}, log: (msg) => errors.push(msg) },
  )
  const bot = handle.bot
  assert.equal(bot.supports('gateway:card'), true)
  assert.deepEqual(bot.replyElements, extensions)
  await bot.editMessage('c', 'm', 'new')
  assert.deepEqual(server.state.requests.at(-1), {
    url: '/v1/message.update',
    account: '42',
    body: { channel_id: 'c', message_id: 'm', content: 'new' },
  })
  await assert.rejects(bot.editMessage('c', 'denied', 'new'), /403/)
  await assert.rejects(bot.deleteMessage('c', 'm'), { code: 'UNSUPPORTED_API' })
  assert.match(errors.at(-1), /未实现 deleteMessage/)
  assert.equal(
    server.state.requests.some((row) => row.url === '/v1/message.delete'),
    false,
  )
  assert.deepEqual(
    (await Array.fromAsync(bot.getFriendIter())).map((user) => user.id),
    ['a', 'b'],
  )
  await bot.updateGuildRole('g', 'r', { name: 'new-role' })
  assert.deepEqual(server.state.requests.at(-1).body, {
    guild_id: 'g',
    role_id: 'r',
    data: { name: 'new-role' },
  })
  assert.deepEqual(await bot.internal.发朋友圈({ text: 'demo' }), { data: 12, status: 'ok' })
  assert.equal(decodeURIComponent(server.state.requests.at(-1).url), '/v1/internal/发朋友圈')
  server.pushEvent({
    type: 'login-updated',
    login: { platform: 'discord', user: { id: 'wrong' }, features: [] },
  })
  server.pushEvent({
    type: 'login-updated',
    login: { platform: 'discord', user: { id: '42', name: 'changed' }, features: [] },
  })
  await waitFor(() => !bot.supportsApi('editMessage'))
  assert.equal((await bot.getLogin()).user.name, 'changed')
  assert.equal(bot.supports('gateway:card'), false)
  assert.equal(bot.replyElements, undefined)
  await assert.rejects(bot.sendMessage('c', 'disabled'), { code: 'UNSUPPORTED_API' })
  await assert.rejects(bot.editMessage('c', 'm', 'blocked'), { code: 'UNSUPPORTED_API' })
  assert.match(errors.at(-1), /未实现 editMessage/)
  server.pushEvent({
    type: 'login-updated',
    login: { platform: 'discord', user: { id: '42' }, features: ['message.create'] },
  })
  await waitFor(() => bot.supports('gateway:card'))
  assert.deepEqual(bot.replyElements, extensions)
})
