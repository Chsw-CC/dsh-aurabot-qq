import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'
import { BUILTINS } from '../../packages/index.ts'
import { apply } from '../../packages/modules/output-style/index.ts'
import { toneSettings } from '../../packages/modules/output-style/settings.ts'
import { tonePrompt } from '../../packages/modules/output-style/tone/draft.ts'
import {
  collectReviewTargets,
  createStyleReviewer,
  isApprovalReply,
  reviewBeforeSend,
} from '../../packages/modules/output-style/reviewer.ts'
import { registerOutboundPolicyRoutes } from '../../packages/modules/output-style/outbound-policy.ts'
import { createOutbound } from '../../packages/modules/chat/delivery/outbound.ts'
import { createModuleEvents } from '../../src/core/module/kernel/events.ts'
import { createSendEvents } from '../../src/core/bot/send-events.ts'
import { wrapAdapterBot } from '../../src/core/bot/instance/bot.ts'
import { apply as applyOutboundFilter } from '../../packages/modules/outbound-filter/filter.ts'

const enabled = toneSettings({ toneEnabled: true, strength: 'max', marks: 'max' })

test('内置输出风格控制仅保留提示词控制，不再注册 fish_* 模型工具', async (t) => {
  const mod = BUILTINS.find((item) => item.id === 'output-style')
  assert.equal(mod.name, '输出风格控制')
  const path = mkdtempSync(join(tmpdir(), 'aurabot-output-style-'))
  t.after(() => cleanupDir(path))
  const providers = []
  let toolRegistered = 0
  const subscribed = []
  const settings = {}
  apply({
    config: settings,
    prompt: (fn) => providers.push(fn),
    tool: () => {
      toolRegistered++
    },
    on: (event, fn, options) => subscribed.push({ event, fn, options }),
    dataDir: (name) => join(path, name),
    server: { get() {}, post() {} },
  })
  assert.equal(toolRegistered, 0, '不应再向模型注册 aura-tool-fish_* 工具')
  const beforeSend = subscribed.find((item) => item.event === 'before-send')
  assert.ok(beforeSend, '应监听 before-send 事件')
  assert.equal(
    beforeSend.options?.prepend,
    true,
    'before-send 应前置注册，确保 outbound-filter 仍作最终安全兜底',
  )

  const promptOf = (where) => providers.map((provider) => provider(where)).join('')
  const privateChat = { target: { type: 'private' } }
  const defaultPrompt = promptOf(privateChat)
  assert.match(defaultPrompt, /去掉模型的人机味/)
  assert.doesNotMatch(defaultPrompt, /aura-tool-fish_/)
  assert.doesNotMatch(tonePrompt(enabled), /aura-tool-fish_/)
  Object.assign(settings, enabled)
  for (const type of ['private', 'group']) {
    assert.match(promptOf({ target: { type } }), /去掉模型的人机味/)
  }
  assert.equal(promptOf({ chat: { kind: 'system' } }), '')
  settings.toneEnabled = false
  assert.equal(promptOf(privateChat), '')
})

test('目标块提取与放行回复识别：仅改写 text / 未合成 voice / forward 内语言内容，跳过 quote/at/媒体/已合成语音', () => {
  assert.equal(collectReviewTargets([]).length, 0)
  assert.equal(collectReviewTargets([{ type: 'text', attrs: { content: '   \n ' } }]).length, 0)
  assert.equal(
    collectReviewTargets([{ type: 'image', attrs: { url: 'https://example.com/a.png' } }]).length,
    0,
  )
  assert.equal(collectReviewTargets([{ type: 'voice', attrs: { url: 'base64://abc' } }]).length, 0)
  assert.equal(collectReviewTargets([{ type: 'forward', attrs: { id: 'fwd-1' } }]).length, 0)
  assert.equal(
    collectReviewTargets([
      {
        type: 'quote',
        attrs: { id: 'm1' },
        children: [{ type: 'text', attrs: { content: '别人的话不要改' } }],
      },
      { type: 'at', attrs: { id: 'u1', name: '小明' } },
      { type: 'text', attrs: { content: ' ' } },
      { type: 'image', attrs: { url: 'https://example.com/a.png' } },
    ]).length,
    0,
  )

  const mixed = [
    { type: 'quote', attrs: { id: 'm1' } },
    { type: 'at', attrs: { id: 'u1' } },
    { type: 'text', attrs: { content: ' 非常理解您的诉求' } },
    { type: 'image', attrs: { url: 'https://example.com/a.png' } },
  ]
  const mixedTargets = collectReviewTargets(mixed)
  assert.equal(mixedTargets.length, 1)
  assert.equal(mixedTargets[0].kind, 'text')
  assert.equal(mixedTargets[0].text, '非常理解您的诉求')
  mixedTargets[0].apply('哎呀我懂你啦')
  assert.deepEqual(mixed, [
    { type: 'quote', attrs: { id: 'm1' } },
    { type: 'at', attrs: { id: 'u1' } },
    { type: 'text', attrs: { content: ' 哎呀我懂你啦' } },
    { type: 'image', attrs: { url: 'https://example.com/a.png' } },
  ])

  const voiceAndForward = [
    { type: 'voice', attrs: {}, children: [{ type: 'text', attrs: { content: '语音正文' } }] },
    {
      type: 'forward',
      attrs: {},
      children: [
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '1', name: '大肥鱼' } },
            { type: 'text', attrs: { content: '合并转发里的正文' } },
          ],
        },
      ],
    },
  ]
  const vfTargets = collectReviewTargets(voiceAndForward)
  assert.deepEqual(
    vfTargets.map((item) => [item.kind, item.text]),
    [
      ['voice', '语音正文'],
      ['forward', '合并转发里的正文'],
    ],
  )

  assert.equal(isApprovalReply('true'), true)
  assert.equal(isApprovalReply('`TRUE`'), true)
  assert.equal(isApprovalReply('符合。'), true)
  assert.equal(isApprovalReply('是'), true)
  assert.equal(isApprovalReply('哎呀我刚看到，等下就去！'), false)
})

test('before-send 持续会话审核：首轮发人格简述，次轮仅发待审文本；符合放行、不符改写并兼容 outbound-filter', async () => {
  const calls = []
  const replies = [
    'true',
    '哎呀别急嘛，我现在就去看看~',
    '嗯嗯知道了',
    '泄露 sk-secret1234567890abcd',
  ]
  const reviewer = createStyleReviewer({
    ask: async (options) => {
      calls.push(options)
      return replies.shift() ?? 'true'
    },
  })
  const persona = {
    id: 'dafeiyu',
    name: '大肥鱼',
    summary: '大肥鱼习惯用短句和你聊天，熟了会撒娇。',
  }
  const settings = toneSettings({ toneEnabled: true, strength: 'normal', maxHistoryTurns: 2 })

  const events = createModuleEvents((_owner, _event, error) => {
    throw error
  })

  applyOutboundFilter({
    config: { patterns: ['sk-[\\w-]{10,}'] },
    logger: { warn() {} },
    on: (name, fn, opts) => events.subscribe('outbound-filter', name, fn, opts),
  })
  events.subscribe(
    'output-style',
    'before-send',
    async (event) => {
      await reviewBeforeSend(event, { settings, reviewer, resolvePersona: () => persona })
    },
    { prepend: true },
  )

  const delivered = []
  const sendEvents = createSendEvents(events.claim, () => {})
  const bot = wrapAdapterBot(
    {
      id: 'qq-1',
      selfId: '10001',
      platform: 'onebot',
      status: 'online',
      supports: () => true,
      sendMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'm1' }
      },
      sendPrivateMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'm2' }
      },
    },
    {
      allowed: () => true,
      log() {},
      events: sendEvents,
    },
  )

  await bot.sendPrivateMessage('u1', [
    { type: 'image', attrs: { url: 'https://example.com/1.png' } },
  ])
  assert.equal(calls.length, 0)
  assert.equal(delivered.length, 1)

  await bot.sendPrivateMessage('u1', '晚上好呀')
  assert.equal(calls.length, 1)
  assert.match(calls[0].text, /【人格简述】/)
  assert.match(calls[0].text, /大肥鱼/)
  assert.match(calls[0].text, /晚上好呀/)
  assert.deepEqual(calls[0].history, [])
  assert.equal(delivered[1], '晚上好呀')

  await bot.sendPrivateMessage('u1', '非常理解您的诉求，首先我为您核查一下。')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].sessionId, calls[0].sessionId, '次轮应复用同一持续会话 sessionId')
  assert.doesNotMatch(calls[1].text, /【人格简述】/, '次轮不应重复发送人格简述')
  assert.match(calls[1].text, /非常理解您的诉求/)
  assert.equal(calls[1].history.length, 2, '次轮应携带首轮对话历史')
  assert.equal(delivered[2], '哎呀别急嘛，我现在就去看看~')

  await bot.sendPrivateMessage('u1', '收到，我将立即处理。')
  assert.equal(calls.length, 3)
  assert.notEqual(calls[2].sessionId, calls[0].sessionId, '超过轮数上限后应开启新会话')
  assert.match(calls[2].text, /【人格简述】/)
  assert.deepEqual(calls[2].history, [])
  assert.equal(delivered[3], '嗯嗯知道了')

  const blocked = await bot.sendPrivateMessage('u1', '这里有一条普通消息')
  assert.deepEqual(blocked, { ok: false, cancelled: true })
  assert.equal(delivered.length, 4)
})

test('before-send 精准改写：保留 quote/at/媒体，voice 在 TTS 合成前改写，forward 递归改写', async () => {
  const calls = []
  const spoken = []
  const delivered = []
  const replies = [
    '哎呀我马上帮你看看~',
    '别着急呀，我现在就念给你听',
    '第一条转发的口语版',
    '转发里的语音口语版',
  ]
  const reviewer = createStyleReviewer({
    ask: async (options) => {
      calls.push(options)
      return replies.shift() ?? 'true'
    },
  })
  const persona = { id: 'dafeiyu', name: '大肥鱼', summary: '短句聊天，自然口语。' }
  const settings = toneSettings({ toneEnabled: true, strength: 'normal', maxHistoryTurns: 20 })

  const events = createModuleEvents((_owner, _event, error) => {
    throw error
  })
  applyOutboundFilter({
    config: { patterns: ['sk-[\\w-]{10,}'] },
    logger: { warn() {} },
    on: (name, fn, opts) => events.subscribe('outbound-filter', name, fn, opts),
  })
  events.subscribe(
    'output-style',
    'before-send',
    async (event) => {
      await reviewBeforeSend(event, { settings, reviewer, resolvePersona: () => persona })
    },
    { prepend: true },
  )

  const sendEvents = createSendEvents(events.claim, () => {})
  const bot = wrapAdapterBot(
    {
      id: 'qq-1',
      selfId: '10001',
      platform: 'onebot',
      status: 'online',
      supports: () => true,
      sendMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'm1' }
      },
      sendPrivateMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'm2' }
      },
    },
    {
      allowed: () => true,
      log() {},
      events: sendEvents,
      speak: async (text) => {
        spoken.push(text)
        return `file:///tts/${spoken.length}.mp3`
      },
    },
  )

  await bot.sendMessage('g1', [
    { type: 'quote', attrs: { id: 'q-99' } },
    { type: 'at', attrs: { id: 'u-42', name: '小明' } },
    { type: 'text', attrs: { content: ' 非常理解您的诉求，我将立即为您处理。' } },
  ])
  assert.equal(calls.length, 1)
  assert.deepEqual(delivered[0], [
    { type: 'quote', attrs: { id: 'q-99' } },
    { type: 'at', attrs: { id: 'u-42', name: '小明' } },
    { type: 'text', attrs: { content: ' 哎呀我马上帮你看看~' } },
  ])

  await bot.sendMessage('g1', '<voice>非常理解您的诉求，请稍候。</voice>')
  assert.equal(calls.length, 2)
  assert.match(calls[1].text, /【待发送语音内容】/)
  assert.deepEqual(spoken, ['别着急呀，我现在就念给你听'])
  assert.deepEqual(delivered[1], [{ type: 'voice', attrs: { url: 'file:///tts/1.mp3' } }])

  await bot.sendMessage('g1', [
    {
      type: 'forward',
      attrs: {},
      children: [
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            { type: 'text', attrs: { content: '首先为您总结如下。' } },
          ],
        },
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            {
              type: 'voice',
              attrs: {},
              children: [{ type: 'text', attrs: { content: '其次再补充一点。' } }],
            },
          ],
        },
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            { type: 'image', attrs: { url: 'https://example.com/pic.png' } },
          ],
        },
      ],
    },
  ])
  assert.equal(calls.length, 4)
  assert.deepEqual(spoken, ['别着急呀，我现在就念给你听', '转发里的语音口语版'])
  assert.deepEqual(delivered[2], [
    {
      type: 'forward',
      attrs: {},
      children: [
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            { type: 'text', attrs: { content: '第一条转发的口语版' } },
          ],
        },
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            { type: 'voice', attrs: { url: 'file:///tts/2.mp3' } },
          ],
        },
        {
          type: 'message',
          attrs: {},
          children: [
            { type: 'author', attrs: { id: '10001', name: '大肥鱼' } },
            { type: 'image', attrs: { url: 'https://example.com/pic.png' } },
          ],
        },
      ],
    },
  ])

  await bot.sendMessage('g1', [{ type: 'voice', attrs: { url: 'base64://ZmFrZQ==' } }])
  await bot.sendMessage('g1', [
    { type: 'quote', attrs: { id: 'q-1' } },
    { type: 'at', attrs: { id: 'u-1' } },
    { type: 'image', attrs: { url: 'https://example.com/only.png' } },
  ])
  assert.equal(calls.length, 4)

  const blockedVoice = await bot.sendMessage('g1', '<voice>sk-secret1234567890abcd</voice>')
  assert.deepEqual(blockedVoice, { ok: false, cancelled: true })
  assert.equal(spoken.length, 2, '被拦截的语音不应触发 TTS 合成')
})

test('聊天出站 sendVoice 在 TTS 合成前触发 before-send 风格改写，合成后不再二次审核', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-output-style-voice-'))
  t.after(() => cleanupDir(dir))
  const fakeAudio = join(dir, 'fake.mp3')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(fakeAudio, 'fake-mp3-bytes')

  const reviewCalls = []
  const spoken = []
  const delivered = []
  const reviewer = createStyleReviewer({
    ask: async (options) => {
      reviewCalls.push(options)
      return '好呀我马上就去办'
    },
  })
  const persona = { id: 'dafeiyu', name: '大肥鱼', summary: '自然口语' }
  const settings = toneSettings({ toneEnabled: true })
  const events = createModuleEvents((_owner, _event, error) => {
    throw error
  })
  events.subscribe(
    'output-style',
    'before-send',
    async (event) => {
      await reviewBeforeSend(event, { settings, reviewer, resolvePersona: () => persona })
    },
    { prepend: true },
  )

  const sendEvents = createSendEvents(events.claim, () => {})
  const bot = wrapAdapterBot(
    {
      id: 'qq-1',
      selfId: '10001',
      platform: 'onebot',
      status: 'online',
      supports: () => true,
      sendMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'v1' }
      },
      sendPrivateMessage: async (_target, content) => {
        delivered.push(content)
        return { id: 'v2' }
      },
    },
    {
      allowed: () => true,
      log() {},
      events: sendEvents,
    },
  )

  const outbound = createOutbound({
    getConfig: () => ({
      enabled: true,
      debug: false,
      voice: { enabled: true },
      chat: {},
      files: {},
      security: {},
    }),
    log: { info() {}, warn() {}, debug() {} },
    bot: () => bot,
    outbox: { enqueue() {} },
    stickers: {},
    tts: {
      speak: async (text) => {
        spoken.push(text)
        return { engine: 'mock', file: fakeAudio }
      },
    },
    hooks: {
      beforeVoice: async (chatId, text) => {
        const event = {
          bot,
          platform: bot.platform,
          botId: bot.id,
          type: 'private',
          userId: 'u1',
          target: { platform: bot.platform, botId: bot.id, type: 'private', id: 'u1' },
          elements: [
            { type: 'voice', attrs: {}, children: [{ type: 'text', attrs: { content: text } }] },
          ],
        }
        if (await events.claim('before-send', event)) return { cancelled: true, text: '' }
        return { cancelled: false, text: event.elements[0]?.children?.[0]?.attrs?.content ?? text }
      },
    },
    isDisposed: () => false,
    bump() {},
    pnow: () => 'dafeiyu',
    sentIds: new Set(),
    outputScope: { getStore: () => null },
    outputSources: new Map(),
    currentPromptSources: () => null,
    groupEngaged: new Map(),
    groupEngagedRun: new Map(),
    groupInterjects: new Map(),
    groupChatAllowed: () => true,
    cleaningFor: () => ({}),
    membersOf: async () => [],
    wantsOutbound: () => false,
    passOutbound: () => ({ action: 'allow' }),
    settleOutbound() {},
    noteProactive: async () => {},
    pause: async () => {},
  })

  const ok = await outbound.sendVoice('private:u1#onebot/qq-1', '非常理解您的诉求，我将立即处理。')
  assert.equal(ok, true)
  assert.equal(reviewCalls.length, 1, '合成前审核一次，合成后的 base64 音频不再二次审核')
  assert.deepEqual(spoken, ['好呀我马上就去办'])
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0][0].type, 'voice')
  assert.match(delivered[0][0].attrs.url, /^base64:\/\//)
})

test('before-send 审核模型报错或超时时自动放行原文，不阻断消息发送', async () => {
  const warnings = []
  const reviewer = createStyleReviewer({
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    ask: async () => {
      throw new Error('network down')
    },
  })
  const event = {
    platform: 'onebot',
    botId: 'qq-1',
    type: 'private',
    userId: 'u1',
    target: { platform: 'onebot', botId: 'qq-1', type: 'private', id: 'u1' },
    elements: [{ type: 'text', attrs: { content: '原文照发' } }],
  }
  const res = await reviewBeforeSend(event, {
    settings: enabled,
    reviewer,
    resolvePersona: () => ({ id: 'dafeiyu', name: '大肥鱼', summary: '短句聊天' }),
  })
  assert.equal(res.skipped, true)
  assert.equal(event.elements[0].attrs.content, '原文照发')
  assert.ok(warnings.some((line) => line.includes('network down')))
})

test('从新页面保存推送策略保留原配置，包括已设置的根级档位', async () => {
  let config = {
    outboundPolicy: { tier: 'gate' },
    ext: { outboundPolicy: { tier: 'gate', sharedDailyMax: 3 } },
  }
  let handle
  registerOutboundPolicyRoutes({
    http: {
      route: (_, fn) => {
        handle = fn
      },
      readBody: async (req) => req.body,
    },
    getConfig: () => config,
    setConfig: (next) => {
      config = next
    },
    log: { info() {} },
  })
  assert.equal(
    (await handle({ method: 'POST', body: { tier: 'broker', activePolicy: 'purpose' } })).ok,
    true,
  )
  assert.deepEqual(config, {
    outboundPolicy: { tier: 'broker' },
    ext: { outboundPolicy: { tier: 'broker', activePolicy: 'purpose', sharedDailyMax: 3 } },
  })
})
