import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { fileLimitBytes } from '../../src/core/message/media/limits.ts'
import { createGroupEvents } from '../../packages/modules/chat/events/group.ts'
import { createNoticeHandler } from '../../packages/modules/chat/events/notices.ts'
import { noticeText } from '../../src/chat/reply/notices/index.ts'

test('聊天默认设置与旧下载配置共用同一份规范化结果', () => {
  const defaults = normalize({})
  assert.equal(defaults.chat.everyStep, 'auto')
  assert.equal(defaults.chat.triggers.poke, true)
  assert.equal(defaults.group.ownerTools, 'owner')
  assert.equal(fileLimitBytes(defaults), 50 * 1048576)
  const old = {
    security: { downloadMaxMB: 70 },
    files: { maxMB: 50 },
    media: { receiveImages: false, maxImageMB: 16, maxImages: 3 },
    ext: { market: { proxyEnabled: false, proxies: ['hk'], registry: 'local' } },
  }
  const saved = normalize(old)
  assert.equal(fileLimitBytes(saved), 70 * 1048576)
  assert.deepEqual(saved.media, { cacheEnabled: true, cacheHours: 12, cacheGB: 10, cacheLarge: true, maxImages: 3 })
  assert.deepEqual(saved.github, { proxyEnabled: false, proxies: ['hk'] })
  assert.deepEqual(saved.ext.market, { registry: 'local' })
  assert.equal(old.ext.market.proxyEnabled, false)
  assert.equal(normalize({ ...old, files: { maxMB: 100 } }).files.maxMB, 100)
  assert.equal(normalize({ ...saved, chat: { everyStep: false } }).chat.everyStep, false)
  assert.deepEqual(normalize(saved).github, saved.github)
})

test('关闭戳触发后，戳机器人和戳群友都只记入下轮上下文', async () => {
  const config = normalize({ chat: { triggers: { poke: false } }, inboundAccess: { groups: [{ platform: 'sandbox', id: 'room' }] } })
  const noticesFor = new Map()
  const bot = () => ({ platform: 'sandbox', id: 'sandbox-bot', selfId: 'bot' })
  const notice = createNoticeHandler({
    bot,
    noticesFor,
    noticeText,
    allowed: () => true,
    userName: async (id) => id,
    logChat() {},
    isDisposed: () => false,
    faces: {},
    sentIds: new Set(),
  })
  const events = createGroupEvents({
    bot,
    getConfig: () => config,
    isDisposed: () => false,
    recordNotice: notice.onNotice,
    onMessage: () => assert.fail('戳一戳不应触发回复'),
  })
  for (const targetId of ['bot', 'Bob'])
    await events.onPoke({
      action: 'poke',
      type: 'group',
      channelId: 'room',
      userId: 'Alice',
      targetId,
    })
  assert.deepEqual(
    [...noticesFor.values()],
    [['Alice(Alice)戳了戳你', 'Alice(Alice)戳了戳Bob(Bob)']],
  )
})

test('适配器连续下发消息和双轨撤回时，聊天入口按原顺序接收一次删除事件', async (t) => {
  const { createTransport } = await import('../../packages/app/runtime/transport.ts')
  const { createChatGateway } = await import('../../packages/app/runtime/chat-gateway.ts')
  const { oneBotNotice, chatNotice } = await import('../../packages/adapters/qq/onebot-v11/src/notices.ts')
  const { qqBot, SCOPE } = await import('../helpers/hub.js')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'ordered-deletion-'))
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  const cfg = normalize({ enabled: true,
    owners: [{ ...SCOPE, userId: '10001' }], inboundAccess: { allBots: [SCOPE] } })
  const started = Promise.withResolvers(), hold = Promise.withResolvers()
  const deletion = Promise.withResolvers()
  const received = [], removed = [], publicEvents = []
  const directory = { authority: () => 5, observe: async (_account, msg) => {
    if (msg.messageId === '4') { started.resolve(); await hold.promise }
    return 5
  } }
  const log = { info() {}, debug() {}, warn() {}, error() {}, child() { return this } }
  const hub = { recallQuote: (_room, mid) => removed.push(mid), onNotice: async (ev) => {
    received.push(ev)
    deletion.resolve()
  } }
  const gateway = createChatGateway({ ctx: { effect() {} }, directory, logger: log,
    engines: () => ({ hubFor: () => hub }) })
  const transport = createTransport({ getConfig: () => cfg, directory, log,
    emit: (event) => publicEvents.push(event), hasListeners: () => false,
    beforeEvent: gateway.beforeEvent, beforeMessage() {},
    respond: (session) => { received.push(session.messageId) },
  })
  let wire
  const handle = await transport.adapterRegistry.start({ platform: 'qq',
    events: ['message-deleted'], connect: (_cfg, runtime) => {
      wire = runtime
      return qqBot({}, '10002')
    } })
  t.after(async () => { await handle.dispose(); transport.closeQuoteHistory() })
  wire.emitMessage({ type: 'private', channelId: '10001', userId: '10001', content: '第四条', messageId: '4' })
  await started.promise
  const raw = { post_type: 'notice', notice_type: 'friend_recall', user_id: 10001,
    message_id: 1, self_id: 10002, time: 1700000000 }
  wire.emitEvent('message-deleted', oneBotNotice(raw, 5))
  wire.emitEvent('chat-notice', chatNotice(raw))
  assert.deepEqual(removed, ['1'])
  assert.ok(publicEvents.includes('message-deleted'))
  assert.deepEqual(received, [])
  hold.resolve()
  await deletion.promise
  assert.equal(received.length, 2)
  assert.equal(received[0], '4')
  assert.deepEqual([received[1].action, received[1].messageId, received[1].userId, received[1].timestamp],
    ['recall', '1', '10001', 1700000000000])
})
