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
  assert.equal(defaults.chat.triggers.poke, false)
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
  assert.deepEqual(saved.media, { maxImages: 3 })
  assert.deepEqual(saved.github, { proxyEnabled: false, proxies: ['hk'] })
  assert.deepEqual(saved.ext.market, { registry: 'local' })
  assert.equal(old.ext.market.proxyEnabled, false)
  assert.equal(normalize({ ...old, files: { maxMB: 100 } }).files.maxMB, 100)
  assert.equal(normalize({ ...saved, chat: { everyStep: false } }).chat.everyStep, false)
  assert.deepEqual(normalize(saved).github, saved.github)
})

test('关闭戳触发后，戳机器人和戳群友都只记入下轮上下文', async () => {
  const config = normalize({ inboundAccess: { groups: [{ platform: 'sandbox', id: 'room' }] } })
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
