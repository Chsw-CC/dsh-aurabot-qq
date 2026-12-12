import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatToolsFor } from '../helpers/chat-tools.js'

function setup({
  level = 'full',
  kind = 'private',
  ownerAll = true,
  files = { enabled: true },
  hubOver = {},
} = {}) {
  const sent = [],
    images = []
  const hub = {
    turnSendersAllOwner: () => ownerAll,
    checkSendableFile: () => ({ src: '/tmp/a.zip', external: false, size: 1, maxBytes: 1 << 20 }),
    sendImage: async (chatId) => {
      images.push(chatId)
      return { message_id: 1 }
    },
    sendFile: async (chatId) => {
      sent.push(chatId)
      return { message_id: 2 }
    },
    ...hubOver,
  }
  const cfg = {
    enabled: true,
    owners: [{ platform: 'qq', userId: '1' }],
    allow: { private: [], groups: ['9'] },
    files,
  }
  const tools = chatToolsFor({ config: cfg, hub, where: { kind, level, sessionId: 's1' } })
  return { tool: tools.find((t) => t.name === 'aura-tool-send_file'), sent, images, cfg }
}

test('主人私聊：能发，走 sendFile', async () => {
  const s = setup()
  const r = await s.tool.execute({ file: '/tmp/a.zip' })
  assert.equal(r.ok, true)
  assert.equal(r.message, '文件发出去了：a.zip')
  assert.deepEqual(s.sent, ['private:1#qq/adapter-onebot'])
})

test('群聊里这一轮说话的全是主人：能发到群里', async () => {
  const s = setup({ kind: 'group', level: 'social' })
  const r = await s.tool.execute({ file: '/tmp/a.zip' })
  assert.equal(r.ok, true)
  assert.deepEqual(s.sent, ['group:9#qq/adapter-onebot'])
})

test('群里主人和别人同处这一轮：拒绝，一条都不发', async () => {
  const s = setup({ kind: 'group', level: 'social', ownerAll: false })
  assert.equal(s.tool, undefined)
  let owner = true
  const before = setup({ kind: 'group', level: 'social', hubOver: { turnSendersAllOwner: () => owner } })
  owner = false
  const r = await before.tool.execute({ file: '/tmp/a.zip' })
  assert.equal(r.ok, false)
  assert.match(r.message, /只有主人开口时才能发文件/)
  assert.deepEqual(before.sent, [])
  assert.deepEqual(before.images, [])
})

test('别人私聊里根本没有这个工具', () => {
  assert.equal(setup({ kind: 'private', level: 'social' }).tool, undefined)
})

test('面板关掉发文件：群里也不挂', () => {
  assert.equal(setup({ kind: 'group', level: 'social', files: { enabled: false } }).tool, undefined)
})

test('图片：先按图发，不走 sendFile', async () => {
  const s = setup()
  const r = await s.tool.execute({ file: '/tmp/a.png' })
  assert.equal(r.ok, true)
  assert.equal(r.message, '图片发出去了：a.png')
  assert.deepEqual(s.images, ['private:1#qq/adapter-onebot'])
  assert.deepEqual(s.sent, [])
})

test('图片明确发不出去时，按文件发', async () => {
  const s = setup({ hubOver: { sendImage: async () => null } })
  const r = await s.tool.execute({ file: '/tmp/a.png' })
  assert.equal(r.ok, true)
  assert.equal(r.message, '文件发出去了：a.png')
  assert.deepEqual(s.sent, ['private:1#qq/adapter-onebot'])
})

test('图片结果不确定（超时）：报错，绝不按文件再发一份', async () => {
  const s = setup({
    hubOver: {
      sendImage: async () => {
        throw new Error('图片可能已经发出去了，但网关没确认：超时')
      },
    },
  })
  const r = await s.tool.execute({ file: '/tmp/a.png' })
  assert.equal(r.ok, false)
  assert.match(r.message, /可能已经发出去了/)
  assert.deepEqual(s.sent, [])
})

test('路径不在允许目录里：图片也不发，直接报原因', async () => {
  const s = setup({
    hubOver: {
      checkSendableFile: () => {
        throw new Error('这个文件不在允许发送的目录里')
      },
    },
  })
  const r = await s.tool.execute({ file: '/etc/a.png' })
  assert.equal(r.ok, false)
  assert.match(r.message, /不在允许发送的目录里/)
  assert.deepEqual(s.images, [])
  assert.deepEqual(s.sent, [])
})

test('target 不在白名单里：拒绝', async () => {
  const s = setup()
  const r = await s.tool.execute({ file: '/tmp/a.zip', target: 'group:12345#qq/adapter-onebot' })
  assert.equal(r.ok, false)
  assert.match(r.message, /不在白名单里/)
  assert.deepEqual(s.sent, [])
})

test('群里只有主人当轮可读图片文件；拒绝时不取文件、不查视觉', async () => {
  let reads = 0
  let owner = false
  const hub = {
    turnSendersAllOwner: () => owner,
    recentFiles: () => {
      reads++
      return []
    },
  }
  const getTool = () => chatToolsFor({
    config: { allow: { private: [], groups: [] } },
    hub,
    where: { kind: 'group', level: 'social' },
  }).find((x) => x.name === 'aura-tool-read_file')
  assert.equal(getTool(), undefined)
  owner = true
  const read = getTool()
  owner = false
  const r = await read.execute({ name: 'a.jpg' })
  assert.equal(r.ok, false)
  assert.equal(reads, 0)
  assert.match(read.output.render({}, r)[0].text, /没有读取附件的权限/)
  const image = { type: 'image', attachment: { attachmentId: 'preview' } }
  assert.deepEqual(read.output.render({}, { ok: true, message: '预览', image }), [
    { type: 'text', text: '预览' },
    image,
  ])
})
