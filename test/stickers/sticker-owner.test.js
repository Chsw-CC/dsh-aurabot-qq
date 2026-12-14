import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { canCollectSticker } from '../../src/chat/policy/rules/sticker.ts'
import { createIncomingMessages } from '../../packages/modules/chat/events/message.ts'

const account = { platform: 'testing', id: 'bot-a', selfId: 'tester-bot' }
const owner = { platform: account.platform, botId: account.id, userId: 'owner' }
const sender = { kind: 'group', ...owner, userId: 'member' }
const cfgFor = (who) => ({
  enabled: true,
  owners: [owner],
  voice: {},
  group: {},
  stickers: { enabled: true, collect: true, collectWho: who, fromGroups: true, fromPrivate: true },
  inboundAccess: {
    limitGroups: false,
    limitPrivate: false,
    groups: [],
    blockedUsers: [],
    privateUsers: [{ platform: account.platform, botId: account.id, id: 'member' }],
  },
})

test('新配置默认收藏权限 4 及以上用户，自动配图与系统表情关闭', () => {
  const clean = normalize({}).stickers
  assert.equal(clean.collectWho, 'trusted')
  assert.equal(clean.autoChance, 0)
  assert.equal(Object.hasOwn(clean, 'faces'), false)
  for (const mode of ['owner', 'privateWhitelist', 'all']) {
    assert.equal(normalize({ stickers: { collectWho: mode } }).stickers.collectWho, mode)
  }
  assert.equal(normalize({ stickers: { collectWho: 'invalid' } }).stickers.collectWho, 'trusted')
  const custom = normalize({ stickers: { autoChance: 0.3, faces: true } }).stickers
  assert.equal(custom.autoChance, 0.3)
  assert.equal(Object.hasOwn(custom, 'faces'), false)
})

test('仅主人、所有人和具体白名单分别按账号匹配，再与会话来源取交集', () => {
  for (const kind of ['private', 'group']) {
    const from = { ...sender, kind }
    assert.equal(canCollectSticker(cfgFor('owner'), { ...from, userId: owner.userId }), true)
    assert.equal(canCollectSticker(cfgFor('owner'), from), false)
    assert.equal(canCollectSticker(cfgFor('trusted'), { ...from, authority: 3 }), false)
    assert.equal(canCollectSticker(cfgFor('trusted'), { ...from, authority: 4 }), true)
    assert.equal(canCollectSticker(cfgFor('all'), from), true)
    const cfg = cfgFor('privateWhitelist')
    assert.equal(canCollectSticker(cfg, from), true)
    for (const patch of [{ botId: 'other' }, { platform: 'other' }, { userId: 'other' }])
      assert.equal(canCollectSticker(cfg, { ...from, ...patch }), false)
    cfg.inboundAccess.allBots = [{ platform: account.platform, botId: account.id }]
    assert.equal(canCollectSticker(cfg, { ...from, userId: 'unlisted' }), false)
    cfg.stickers[kind === 'private' ? 'fromPrivate' : 'fromGroups'] = false
    assert.equal(canCollectSticker(cfg, from), false)
  }
})

test('入站群表情按实际发送人收藏，授权撤回后在途写入取消', async () => {
  const cfg = cfgFor('privateWhitelist')
  cfg.inboundAccess.groups.push({ platform: account.platform, botId: account.id, id: 'room' })
  const collected = []
  const cached = []
  const state = {
    selfId: account.selfId,
    images: { remember() {} },
    stickers: { remember: (room, images) => cached.push(...images) },
  }
  const { onMessage } = createIncomingMessages({
    getConfig: () => cfg,
    isDisposed: () => false,
    log: { debug() {} },
    activity: {},
    turnGuard: {},
    store: { pnow: () => 'default', isBeforeMemoryReset: () => false },
    groups: { groupBuf: new Map() },
    policy: { isMuted: () => true },
    media: {
      currentMedia: () => state,
      faces: { nameOf() {} },
      quotes: {},
      stickers: {
        async collect(image, room, eligible) {
          collected.push(eligible)
          return { ok: true }
        },
      },
    },
    conversation: { stats: { bump() {} }, refreshFriends() {}, logChat() {} },
  })
  const send = (userId) =>
    onMessage({
      bot: account,
      userId,
      channelId: 'room',
      type: 'group',
      messageId: '42',
      elements: [{ type: 'image', attrs: { sticker: true, src: 'sample.png' } }],
    })
  await send('outsider')
  await send('member')
  assert.equal(collected.length, 1)
  assert.equal(cached.length, 1)
  assert.equal(collected[0](), true)
  cfg.inboundAccess.privateUsers = []
  assert.equal(collected[0](), false)
})
