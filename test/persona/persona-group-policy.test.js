import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'
import { normalize } from '../../src/core/config/index.ts'
import {
  parseImportedPersonaMarkdown,
  parsePersonaFrontMatter,
  serializePersonaFrontMatter,
} from '../../src/persona/frontmatter.ts'
import {
  personaGroupPolicy,
  readPersona,
  savePersona,
  sessionGroupPolicy,
} from '../../src/persona/personas.ts'
import { createIncomingMessages } from '../../packages/modules/chat/events/message.ts'
import { targetOfBot } from '../../src/core/bot/index.ts'

function withTempDataDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-persona-group-policy-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  return dir
}

function makeIncomingHarness(getConfig) {
  const enqueued = []
  const account = { selfId: '' }
  const groups = {
    groupBuf: new Map(),
    groupSaid: new Map(),
    groupEngaged: new Map(),
    groupEngagedRun: new Map(),
    groupInterjects: new Map(),
    groupMusts: new Map(),
  }
  const { onMessage } = createIncomingMessages({
    getConfig,
    log: { info() {}, warn() {}, debug() {}, error() {} },
    isDisposed: () => false,
    store: {
      pnow: () => getConfig().persona.current,
      isBeforeMemoryReset: () => false,
    },
    activity: { selfId: '' },
    groups,
    turnGuard: { pending: new Map(), busyTurns: new Map() },
    policy: {
      isMuted: () => false,
      dislikes: () => false,
      random: () => 0.01,
      onActivity() {},
      hooks: {},
      maybeReact: async () => {},
      mood: () => ({ chatty: 1 }),
      memoryScore: () => 0,
    },
    media: {
      faces: { nameOf: () => '' },
      stickers: { collect() {} },
      currentMedia: () => account,
      transcribe: async () => '',
      imagesOf: async () => [],
      animatedNote: () => '',
      quotes: { info: () => null, images: async () => [] },
    },
    conversation: {
      stats: { bump() {} },
      logChat: async () => {},
      refreshFriends() {},
      repliedToBot: () => false,
      sendSegments: async () => {},
    },
    enqueue: (chat, content, userId, voice, mode) => {
      enqueued.push({ chatId: chat.chatId, chat, content, userId, voice, mode })
    },
  })
  return { onMessage, enqueued, groups }
}

function makeGroupSession({ botId = 'bot-a', selfId = '10001', groupId = '9001', userId = 'u1', text }) {
  const bot = { platform: 'qq', id: botId, selfId }
  const target = targetOfBot(bot, 'group', groupId)
  return {
    bot,
    target,
    type: 'group',
    channelId: groupId,
    userId,
    userName: '群友',
    content: text,
    elements: [{ type: 'text', attrs: { content: text } }],
    authority: 1,
    timestamp: Date.now(),
    messageId: 'm-' + Math.random().toString(36).slice(2),
  }
}

test('front matter 解析、序列化与导入支持 interests / minRelevance / minRecentMessages / activeWindowSec', () => {
  const raw = [
    '---',
    'name: 咖啡猫',
    'description: 喜欢手冲咖啡和桌游',
    'tags: [猫系]',
    'wakeWords: [咖啡猫]',
    'interests:',
    '  - 咖啡',
    '  - 桌游',
    '  - 咖啡',
    'minRelevance: 35%',
    'minRecentMessages: 2',
    'activeWindowSec: 180',
    '---',
    '',
    '你是咖啡猫。',
  ].join('\n')
  const parsed = parsePersonaFrontMatter('coffee-cat', raw)
  assert.deepEqual(parsed.interests, ['咖啡', '桌游'])
  assert.equal(parsed.minRelevance, 0.35)
  assert.equal(parsed.minRecentMessages, 2)
  assert.equal(parsed.activeWindowSec, 180)
  assert.equal(parsed.body, '你是咖啡猫。')

  const serialized = serializePersonaFrontMatter({
    id: 'coffee-cat',
    name: parsed.name,
    description: parsed.description,
    tags: parsed.tags,
    wakeWords: parsed.wakeWords,
    interests: parsed.interests,
    minRelevance: parsed.minRelevance,
    minRecentMessages: parsed.minRecentMessages,
    activeWindowSec: parsed.activeWindowSec,
    body: parsed.body,
  })
  assert.match(serialized, /interests: \[咖啡, 桌游\]/)
  assert.match(serialized, /minRelevance: 0\.35/)
  assert.match(serialized, /minRecentMessages: 2/)
  assert.match(serialized, /activeWindowSec: 180/)

  const imported = parseImportedPersonaMarkdown('coffee-cat.md', serialized)
  assert.equal(imported.ok, true)
  assert.deepEqual(imported.interests, ['咖啡', '桌游'])
  assert.equal(imported.minRelevance, 0.35)
  assert.equal(imported.minRecentMessages, 2)
  assert.equal(imported.activeWindowSec, 180)
})

test('全局配置 normalize 不再保留旧 group 话题与群活跃度字段；内置人格卡携带各自话题与门槛', (t) => {
  withTempDataDir(t)
  const cfg = normalize({
    group: {
      interests: ['旧话题'],
      minRelevance: 0.9,
      minRecentMessages: 9,
      activeWindowSec: 999,
    },
  })
  assert.equal(Object.hasOwn(cfg.group, 'interests'), false)
  assert.equal(Object.hasOwn(cfg.group, 'minRelevance'), false)
  assert.equal(Object.hasOwn(cfg.group, 'minRecentMessages'), false)
  assert.equal(Object.hasOwn(cfg.group, 'activeWindowSec'), false)

  const dafeiyu = readPersona('dafeiyu')
  const xiaohui = readPersona('xiaohui')
  assert.ok(dafeiyu?.interests.includes('白米饭'))
  assert.equal(dafeiyu?.minRelevance, 0.15)
  assert.equal(dafeiyu?.minRecentMessages, 2)
  assert.equal(dafeiyu?.activeWindowSec, 300)
  assert.ok(xiaohui?.interests.includes('卡拉彼丘'))
  assert.ok(!xiaohui?.interests.includes('白米饭'))
})

test('群聊运行时按当前/绑定人格 Markdown 中的话题与群活跃度决定是否插话', async (t) => {
  withTempDataDir(t)
  savePersona('astronomer', {
    name: '观星者',
    interests: ['望远镜', '彗星'],
    minRelevance: 0.25,
    minRecentMessages: 2,
    activeWindowSec: 300,
    body: '你是一名观星爱好者。',
  })
  savePersona('chef', {
    name: '拉面师傅',
    interests: ['拉面', '豚骨'],
    minRelevance: 0.25,
    minRecentMessages: 2,
    activeWindowSec: 300,
    body: '你是一名拉面师傅。',
  })

  let cfg = normalize({
    enabled: true,
    persona: { current: 'astronomer' },
    inboundAccess: { allBots: [{ platform: 'qq', botId: 'bot-a' }] },
    group: {
      proactiveEnabled: true,
      interjectChance: 0.9,
      cooldownSec: 0,
      maxPerHour: 20,
      quietHours: [0, 0],
    },
  })

  assert.deepEqual(personaGroupPolicy(cfg, 'astronomer'), {
    interests: ['望远镜', '彗星'],
    minRelevance: 0.25,
    minRecentMessages: 2,
    activeWindowSec: 300,
  })

  const { onMessage, enqueued } = makeIncomingHarness(() => cfg)

  // 第 1 条消息：群冷清（recent=1 < minRecentMessages=2），即使命中「望远镜」也不插话
  await onMessage(makeGroupSession({ text: '今晚想买个望远镜看星星' }))
  assert.equal(enqueued.length, 0)

  // 第 2 条消息：无关话题，但 recent=2 且前一条刚提过望远镜 -> 命中观星者兴趣，触发插话
  await onMessage(makeGroupSession({ text: '刚看到彗星新闻了' }))
  assert.equal(enqueued.length, 1)
  assert.equal(enqueued[0].mode, 'interject')

  // 切换到拉面师傅人格，开启新群：聊望远镜与彗星相关度为 0，不插话；聊拉面才插话
  cfg = { ...cfg, persona: { ...cfg.persona, current: 'chef' } }
  const sessionPol = sessionGroupPolicy(cfg, targetOfBot({ platform: 'qq', id: 'bot-a', selfId: '10001' }, 'group', 'g2'))
  assert.deepEqual(sessionPol.interests, ['拉面', '豚骨'])

  const h2 = makeIncomingHarness(() => cfg)
  await h2.onMessage(makeGroupSession({ groupId: 'g2', text: '今天天气不错' }))
  await h2.onMessage(makeGroupSession({ groupId: 'g2', text: '听说望远镜打折了' }))
  assert.equal(h2.enqueued.length, 0, '拉面师傅对望远镜不感兴趣，不应插话')

  await h2.onMessage(makeGroupSession({ groupId: 'g2', text: '宵夜去吃豚骨拉面吧' }))
  assert.equal(h2.enqueued.length, 1, '命中拉面师傅感兴趣的话题，应插话')
  assert.equal(h2.enqueued[0].mode, 'interject')
})
