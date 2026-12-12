import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_GROUP_POLICY } from '../../src/chat/policy/rules/group.ts'
import { createGroupScenes } from '../../src/chat/policy/rules/group-scene.ts'
import { roomKey } from '../../src/core/bot/room.ts'
import { DEFAULTS } from '../../src/core/config/shape/defaults.ts'
import { createIncomingMessages } from '../../packages/modules/chat/events/message.ts'

const TEST_CHAT_ID = roomKey({ platform: 'onebot', botId: 'bot1', type: 'group', id: '10001' })

function makeIncomingHarness({ askModel, group = {}, imagesOf = async () => [] } = {}) {
  const groupBuf = new Map()
  const groupSaid = new Map()
  const groupEngaged = new Map()
  const groupEngagedRun = new Map()
  const groupInterjects = new Map()
  const groupMusts = new Map()
  const scenes = createGroupScenes()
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
      ...group,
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
      scenes,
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
      imagesOf,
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
  return { onMessage, scenes, groupBuf, enqueued }
}

const scope = JSON.stringify(['onebot', 'bot1', 'dafeiyu', TEST_CHAT_ID])
const user = (uid, mid, elements, quote) => ({
  authority: 1,
  bot: { platform: 'onebot', id: 'bot1', selfId: '99999' },
  type: 'group',
  channelId: '10001',
  userId: uid,
  messageId: mid,
  elements,
  quote,
})
const words = (content) => ({ type: 'text', attrs: { content } })
const at = (id) => ({ type: 'at', attrs: { id } })
const photo = { type: 'image', attrs: { src: 'picture.jpg' } }

test('续接同一人的两句话；第三人定向提问产生歧义后旁听，不增加模型判断', async () => {
  const h = makeIncomingHarness({ group: { engagedEnabled: true }, askModel: assert.fail })
  const scene = h.scenes.deliver(scope, {
    participants: ['kanami'],
    at: Date.now() - 6000,
    text: '我不会偷偷拿呀',
  })
  await h.onMessage(user('kanami', 'a', [words('他还要上班')]))
  await h.onMessage(user('other', 'b', [at('kanami'), words('群主知道吗')]))
  await h.onMessage(user('kanami', 'c', [words('不会知道的')]))
  assert.deepEqual(
    h.enqueued.map((row) => row.meta.messageId),
    ['a'],
  )
  assert.equal(h.groupBuf.get(TEST_CHAT_ID).at(-1).scene.kind, 'ambiguous')
  assert.deepEqual(
    h.scenes.context(scope, scene).map((row) => row.text),
    ['我不会偷偷拿呀', '他还要上班', '@kanami 群主知道吗', '不会知道的'],
  )
})

test('只接索取者的图，旁观者裸图不调用识图，重复事件不入批两次', async () => {
  const h = makeIncomingHarness({
    group: { engagedEnabled: true },
    askModel: assert.fail,
    imagesOf: assert.fail,
  })
  const scene = h.scenes.deliver(scope, {
    participants: ['kanami'],
    at: Date.now() - 65000,
    text: '发我看看',
    expect: { uid: 'kanami', kind: 'image' },
  })
  await h.onMessage(user('other', 'b', [photo]))
  await h.onMessage(user('kanami', 'c', [photo]))
  await h.onMessage(user('kanami', 'c', [photo]))
  assert.equal(h.enqueued.length, 1)
  assert.equal(h.enqueued[0].meta.groupEntry.scene.sceneId, scene)
  assert.equal(h.groupBuf.get(TEST_CHAT_ID).length, 2)
})

test('无人转场时三分钟前的发言仍能收到短评价，独立查看受冷却限制', async () => {
  const h = makeIncomingHarness({
    group: { proactiveEnabled: true, interjectChance: 0.01 },
    askModel: assert.fail,
  })
  h.scenes.deliver(scope, { participants: ['A'], at: Date.now() - 172000, text: '官方刚官宣联动' })
  await h.onMessage(user('B', 'm', [words('竟然还是联网的')]))
  assert.equal(h.enqueued[0].mode, 'interject')
})

test('关闭名字唤醒或指向别人时尊重群开关；保留单独的明确 @', async () => {
  const h = makeIncomingHarness({ group: { ignoreAtOthers: true }, askModel: assert.fail })
  await h.onMessage(user('A', 'other', [at('B'), words('问问她')]))
  await h.onMessage(user('A', 'call', [at('99999'), words('你知道吗')]))
  assert.deepEqual(
    h.enqueued.map((row) => row.meta.messageId),
    ['call'],
  )
})
