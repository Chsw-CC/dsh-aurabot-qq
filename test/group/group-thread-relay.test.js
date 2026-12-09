import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_GROUP_POLICY,
  decideGroupReply,
  touchGroupThread,
  relayGroupThread,
  parseRelayDecision,
} from '../../src/chat/policy/rules/group.ts'
import { roomKey } from '../../src/core/bot/room.ts'
import { DEFAULTS } from '../../src/core/config/shape/defaults.ts'
import { createIncomingMessages } from '../../packages/modules/chat/events/message.ts'

const TEST_CHAT_ID = roomKey({ platform: 'onebot', botId: 'bot1', type: 'group', id: '10001' })

function makeIncomingHarness({ askModel } = {}) {
  const groupBuf = new Map()
  const groupSaid = new Map()
  const groupEngaged = new Map()
  const groupEngagedRun = new Map()
  const groupInterjects = new Map()
  const groupMusts = new Map()
  const groupThreads = new Map()
  const groupRelaySeq = new Map()
  const enqueued = []
  const cfg = {
    enabled: true,
    media: { maxImages: 4 },
    chat: { triggers: { mention: true, quote: true, name: true, private: true, poke: false } },
    group: {
      ...DEFAULT_GROUP_POLICY,
      proactiveEnabled: false,
      engagedEnabled: false,
      interjectChance: 0,
      quietHours: [0, 0],
      relayDebounceMs: 0,
      overrides: {},
    },
    inboundAccess: {
      ...structuredClone(DEFAULTS.inboundAccess),
      groups: [{ platform: 'onebot', id: '10001' }],
    },
    stickers: { collect: false },
    voice: { asr: false },
    memory: {},
  }
  const account = {
    selfId: '99999',
    stickers: { remember() {} },
    images: { remember() {} },
    files: new Map(),
  }
  const { onMessage } = createIncomingMessages({
    getConfig: () => cfg,
    log: { info() {}, debug() {}, warn() {}, error() {} },
    isDisposed: () => false,
    store: { pnow: () => 'dafeiyu', isBeforeMemoryReset: () => false },
    activity: { selfId: '99999', lastChatAt: 0, lastOwnerChatAt: 0, lastPrivateAt: new Map() },
    groups: {
      groupBuf,
      groupSaid,
      groupEngaged,
      groupEngagedRun,
      groupInterjects,
      groupMusts,
      groupThreads,
      groupRelaySeq,
    },
    turnGuard: { pending: new Map(), busyTurns: new Map() },
    policy: {
      isMuted: () => false,
      dislikes: () => false,
      personMeta: () => null,
      random: () => 0.99,
      onActivity() {},
      hooks: null,
      maybeReact() {},
      mood: () => ({ chatty: 1 }),
      memoryScore: () => 0,
      askModel,
    },
    media: {
      faces: { nameOf: () => undefined },
      stickers: { collect: async () => ({ ok: false, reason: 'off' }) },
      currentMedia: () => account,
      transcribe: async () => '',
      imagesOf: async () => [],
      animatedNote: () => '',
      quotes: { info: async () => null, images: async () => [] },
    },
    conversation: {
      stats: { bump() {} },
      logChat: async () => {},
      refreshFriends: async () => {},
      repliedToBot: async () => false,
      sendSegments: async () => {},
      outbox: { discardReplies() {} },
    },
    enqueue: (chat, content, userId, wantVoice, mode, meta) => {
      enqueued.push({ chat, userId, mode, meta })
    },
  })
  return { onMessage, groupThreads, groupBuf, enqueued }
}

test('群聊默认触发频率已回调到约 120%–125% 档位', () => {
  assert.equal(DEFAULT_GROUP_POLICY.interjectChance, 0.22)
  assert.equal(DEFAULT_GROUP_POLICY.cooldownSec, 60)
  assert.equal(DEFAULT_GROUP_POLICY.maxPerHour, 10)
  assert.equal(DEFAULT_GROUP_POLICY.minRelevance, 0.18)
  assert.equal(DEFAULT_GROUP_POLICY.engagedMax, 4)
})

test('decideGroupReply 对 direct/relay 续话直接放行并解析 Y/N 判定', () => {
  const offPolicy = {
    ...DEFAULT_GROUP_POLICY,
    proactiveEnabled: false,
    engagedEnabled: false,
    interjectChance: 0,
  }
  const direct = decideGroupReply({
    policy: offPolicy,
    text: '新版',
    now: 1000,
    hour: 3,
    threadReply: 'direct',
    recentTimes: [],
    interjectTimes: [],
  })
  assert.equal(direct.reply, true)
  assert.equal(direct.mode, 'engaged')

  const relay = decideGroupReply({
    policy: offPolicy,
    text: '其实是因为版本升级了',
    now: 1000,
    hour: 3,
    threadReply: 'relay',
    recentTimes: [],
    interjectTimes: [],
  })
  assert.equal(relay.reply, true)
  assert.equal(relay.mode, 'engaged')

  assert.equal(parseRelayDecision('Y'), 'yes')
  assert.equal(parseRelayDecision('yes, still related'), 'yes')
  assert.equal(parseRelayDecision('N'), 'no')
  assert.equal(parseRelayDecision('无关'), 'no')
  assert.equal(parseRelayDecision(''), 'unknown')
})

test('单人直接续话免 @ 直接触发主会话且不调用额外模型', async () => {
  let askCalls = 0
  const { onMessage, groupThreads, enqueued } = makeIncomingHarness({
    askModel: async () => {
      askCalls++
      return 'Y'
    },
  })
  touchGroupThread(groupThreads, TEST_CHAT_ID, ['userA'], '要原味还是新版喵')
  await onMessage({
    authority: 1,
    bot: { platform: 'onebot', id: 'bot1', selfId: '99999' },
    type: 'group',
    channelId: '10001',
    userId: 'userA',
    userName: '派派',
    messageId: 'm-1',
    elements: [{ type: 'text', attrs: { content: '新版' } }],
  })
  assert.equal(askCalls, 0)
  assert.equal(enqueued.length, 1)
  assert.equal(enqueued[0].mode, 'engaged')
})

test('参与者 @第三方 接力解释时拉入参与集并由轻量判定放行', async () => {
  const calls = []
  const { onMessage, groupThreads, enqueued } = makeIncomingHarness({
    askModel: async (req) => {
      calls.push(req)
      return 'Y'
    },
  })
  const chatId = TEST_CHAT_ID
  touchGroupThread(groupThreads, chatId, ['userA'], '好哦 说说怎么回事')
  await onMessage({
    authority: 1,
    bot: { platform: 'onebot', id: 'bot1', selfId: '99999' },
    type: 'group',
    channelId: '10001',
    userId: 'userA',
    userName: '用户A',
    messageId: 'm-2',
    elements: [
      { type: 'at', attrs: { id: 'userB', name: '用户B' } },
      { type: 'text', attrs: { content: '你解释一下怎么回事吧' } },
    ],
  })
  assert.equal(calls.length, 1)
  assert.equal(groupThreads.get(chatId)?.participants.has('userB'), true)
  assert.equal(enqueued.length, 1)

  await onMessage({
    authority: 1,
    bot: { platform: 'onebot', id: 'bot1', selfId: '99999' },
    type: 'group',
    channelId: '10001',
    userId: 'userB',
    userName: '用户B',
    messageId: 'm-3',
    elements: [{ type: 'text', attrs: { content: '其实就是刚才接口超时了' } }],
  })
  assert.equal(enqueued.length, 2)
  assert.equal(calls.length, 1)
})

test('参与者 @第三方 转头聊无关新话题时轻量判定返回 N 并结束窗口', async () => {
  const { onMessage, groupThreads, enqueued } = makeIncomingHarness({
    askModel: async () => 'N',
  })
  const chatId = TEST_CHAT_ID
  touchGroupThread(groupThreads, chatId, ['userA'], '新版马上，加冰还是热的喵')
  relayGroupThread(groupThreads, chatId, ['userB'], '99999')
  assert.equal(groupThreads.get(chatId)?.participants.has('userB'), true)

  await onMessage({
    authority: 1,
    bot: { platform: 'onebot', id: 'bot1', selfId: '99999' },
    type: 'group',
    channelId: '10001',
    userId: 'userA',
    userName: '用户A',
    messageId: 'm-4',
    elements: [
      { type: 'at', attrs: { id: 'userB', name: '用户B' } },
      { type: 'text', attrs: { content: '帮我打游戏喵' } },
    ],
  })
  assert.equal(enqueued.length, 0)
  assert.equal(groupThreads.has(chatId), false)
})
