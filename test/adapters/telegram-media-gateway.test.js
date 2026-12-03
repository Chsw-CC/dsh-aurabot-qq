import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { apply } from '../../packages/adapters/telegram/src/plugin.ts'
import { inbound } from '../../packages/adapters/telegram/src/message.ts'
import { h } from '../../src/core/message/element/element.ts'

test('Telegram polling downloads captioned photos and uploads binary replies through the Bot API', { timeout: 8000 }, async (t) => {
  const calls = [], incoming = Promise.withResolvers()
  const stop = new AbortController()
  const server = createServer(async (req, res) => {
    const path = req.url
    if (path.startsWith('/file/')) {
      res.writeHead(200, { 'content-type': 'image/jpeg' }).end('image-bytes')
      return
    }
    const action = path.split('/').at(-1)
    const buffers = []
    for await (const chunk of req) buffers.push(chunk)
    const body = Buffer.concat(buffers).toString()
    calls.push({ action, body })
    let result
    if (action === 'getMe') result = { id: 1, first_name: 'bot', is_bot: true }
    else if (action === 'getUpdates') {
      if (JSON.parse(body).offset) return
      result = [{ update_id: 11, channel_post: { sender_chat: {id: -2, title: '频道'}, message_id: 10, date: 1,
        chat: { id: -2, type: 'channel' }, caption: '图片说明', photo: [{ file_id: 'small' }, { file_id: 'big' }] } }]
    } else if (action === 'getFile') result = { file_path: 'photos/photo.jpg' }
    else if (action === 'sendMediaGroup') result = [{message_id: 14, chat: {id: -2}}, {message_id: 15, chat: {id: -2}}]
    else if (['sendPhoto', 'sendSticker', 'sendAnimation', 'sendVideoNote'].includes(action)) result = { message_id: 12, chat: { id: -2 } }
    else result = true
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { stop.abort(); server.closeAllConnections(); server.close() })
  let bot
  await apply({ instanceId: 'telegram', on() {}, adapter: async spec => {
    bot = await spec.connect({}, { signal: stop.signal, emitMessage: incoming.resolve })
    return { bot }
  } }, { token: '1:test', slash: false, endpoint: 'http://127.0.0.1:' + server.address().port })
  const message = await incoming.promise
  assert.equal(message.channelId, '-2')
  assert.equal(message.elements[0].attrs.content, '图片说明')
  assert.equal(message.elements[1].attrs.url, 'data:image/jpeg;base64,aW1hZ2UtYnl0ZXM=')
  assert.deepEqual(JSON.parse(calls.find(call => call.action === 'getFile').body), { file_id: 'big' })
  await bot.sendMessage('-2', [h.text('说明'), h.image(message.elements[1].attrs.url)], { replyTo: '10' })
  const upload = calls.find(call => call.action === 'sendPhoto')
  assert.match(upload.body, /image-bytes/)
  assert.match(upload.body, /说明/)
  assert.match(upload.body, /"message_id":10/)
  const album = await bot.sendMessage('-2', [h.image('https://example.test/a.jpg'), h.image('data:image/png;base64,Yg==')])
  assert.equal(album.id, '15')
  assert.equal(calls.at(-1).action, 'sendMediaGroup')
  assert.match(calls.at(-1).body, /attach:\/\/file1/)
  for (const [field, meta, expected] of [
    ['sticker', {}, 'sendSticker'], ['sticker', { is_video: true }, 'sendSticker'],
    ['sticker', { is_animated: true }, 'sendSticker'], ['animation', {}, 'sendAnimation'], ['video_note', {}, 'sendVideoNote'],
  ]) {
    const incoming = inbound({ message_id: 13, date: 1, chat: { id: 2, type: 'private' }, from: { id: 2 },
      [field]: { file_id: 'native-id', ...meta } }, 13, { id: 1 })
    if (field === 'sticker' && !meta.is_video && !meta.is_animated) {
      assert.equal(incoming.elements[0].type, 'image')
      assert.equal(incoming.elements[0].attrs.sticker, true)
    }
    await bot.sendPrivateMessage('2', incoming.elements)
    assert.equal(calls.at(-1).action, expected)
    assert.match(calls.at(-1).body, /native-id/)
  }
  await bot.internal('sendDocument', { chat_id: -2, document: new Blob(['doc']) })
  assert.match(calls.at(-1).body, /name="document"/)
})

