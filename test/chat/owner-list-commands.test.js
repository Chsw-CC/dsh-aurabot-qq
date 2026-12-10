import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyOwnerCommands } from '../../packages/modules/owner-commands/index.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'
import { Pipeline } from '../../src/core/pipeline/index.ts'
import { h } from '../../src/core/message/element/element.ts'
import { createTransport } from '../../packages/app/runtime/transport.ts'
import {
  defaultInboundAccess,
  listMembership,
} from '../../src/chat/inbound/filter/global-access.ts'
import { DEFAULTS } from '../../src/core/config/shape/defaults.ts'

function makeOwnerHarness() {
  let cfg = structuredClone({
    ...DEFAULTS,
    enabled: true,
    owners: [{ platform: 'qq-official', botId: 'bot-1', userId: 'owner-openid', role: 5 }],
    inboundAccess: structuredClone(defaultInboundAccess),
  })
  const sent = []
  const bot = {
    id: 'bot-1',
    platform: 'qq-official',
    selfId: 'bot-self-1',
    status: 'online',
    async sendGroupMessage(channelId, content) {
      sent.push({ kind: 'group', channelId, content })
    },
    async sendPrivateMessage(userId, content) {
      sent.push({ kind: 'private', userId, content })
    },
    async sendMessage(channelId, content) {
      sent.push({ kind: 'group', channelId, content })
    },
  }
  const directory = {
    authority(_scope, msg) {
      return msg.userId === 'owner-openid' ? 5 : 1
    },
    async observe(_scope, msg) {
      return msg.userId === 'owner-openid' ? 5 : 1
    },
    async authorize() {},
  }
  const transport = createTransport({
    directory,
    getConfig: () => cfg,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    speak: async () => '',
    emit() {},
    hasListeners: () => false,
    emitAsync: async () => {},
    sendEvents: { emit() {}, emitAsync: async () => {} },
    beforeMessage: () => false,
    beforeEvent: () => {},
    respond: async () => 'llm-replied',
  })
  const offs = []
  const api = {
    id: 'owner-commands',
    version: '1.0.0',
    apiVersion: 3,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    core: {},
    dsh: {},
    settings: () => ({}),
    saveSettings: () => ({}),
    setConfig: (patch) => {
      cfg = typeof patch === 'function' ? patch(cfg) : { ...cfg, ...patch }
    },
    config: () => cfg,
    use: () => null,
    lazy: () => ({}),
    has: () => false,
    defineTool: (s) => s,
    tool: () => () => {},
    on: () => () => {},
    emit() {},
    every: () => () => {},
    later: () => () => {},
    onDispose: (fn) => {
      offs.push(fn)
      return () => {}
    },
    context: () => () => {},
    rule: () => () => {},
    tempDir: () => '',
    dataDir: () => '',
    proactive: {},
    ask: async () => {},
    think: async () => '',
    thinkCooldown: () => null,
    chatLog: {},
    http: {
      body: async () => ({}),
      raw: async () => Buffer.alloc(0),
      query: () => ({}),
      send() {},
    },
    media: { download: async () => Buffer.alloc(0) },
    turnFromOwner: () => false,
    text: {},
    route: () => () => {},
  }
  const ctx = createPluginContext(api, {
    pipeline: transport.pipeline,
    rootConfig: () => cfg,
  })
  applyOwnerCommands(ctx)
  return {
    bot,
    sent,
    transport,
    getConfig: () => cfg,
    dispose: () => {
      transport.closeQuoteHistory()
      for (const fn of offs) fn()
    },
  }
}

test('主人专属群黑白名单 4 指令：未加白 OpenID 群放行、@触发与非主人静默忽略', async (t) => {
  const env = makeOwnerHarness()
  t.after(() => env.dispose())

  const groupId = 'openid-group-9f8e7d'
  assert.equal(
    listMembership(env.getConfig().inboundAccess, env.bot, {
      type: 'group',
      channelId: groupId,
      userId: 'guest-1',
    }),
    'ordinary',
  )

  await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'guest-1',
    content: '将此群添加至白名单',
  })
  assert.equal(env.sent.length, 0)
  assert.equal(env.getConfig().inboundAccess.groups.length, 0)

  await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'owner-openid',
    content: '将此群添加至白名单',
    elements: [h.at('bot-self-1'), h.text(' 将此群添加至白名单')],
  })
  assert.equal(env.sent.length, 1)
  assert.match(String(env.sent[0].content), /已将此群添加至白名单/)
  assert.equal(
    listMembership(env.getConfig().inboundAccess, env.bot, {
      type: 'group',
      channelId: groupId,
      userId: 'guest-1',
    }),
    'whitelisted',
  )

  const guestResult = await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'guest-1',
    content: '将此群移出白名单',
  })
  assert.equal(guestResult?.by, 'command')
  assert.equal(env.sent.length, 1)
  assert.equal(env.getConfig().inboundAccess.groups.length, 1)

  await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'owner-openid',
    content: '将此群添加至黑名单',
  })
  assert.match(String(env.sent.at(-1).content), /已将此群添加至黑名单/)
  assert.equal(
    listMembership(env.getConfig().inboundAccess, env.bot, {
      type: 'group',
      channelId: groupId,
      userId: 'guest-1',
    }),
    'blacklisted',
  )

  await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'owner-openid',
    content: '/将此群移出黑名单',
  })
  assert.match(String(env.sent.at(-1).content), /已将此群移出黑名单/)
  assert.equal(
    listMembership(env.getConfig().inboundAccess, env.bot, {
      type: 'group',
      channelId: groupId,
      userId: 'guest-1',
    }),
    'whitelisted',
  )

  await env.transport.dispatchInbound(env.bot, {
    type: 'group',
    channelId: groupId,
    userId: 'owner-openid',
    content: '将此群移出白名单',
  })
  assert.match(String(env.sent.at(-1).content), /已将此群移出白名单/)
  assert.equal(env.getConfig().inboundAccess.groups.length, 0)
})

test('主人黑白名单指令在私聊中提示需在群聊使用', async (t) => {
  const env = makeOwnerHarness()
  t.after(() => env.dispose())
  env.getConfig().inboundAccess.privateUsers.push({
    platform: 'qq-official',
    botId: 'bot-1',
    id: 'owner-openid',
  })
  await env.transport.dispatchInbound(env.bot, {
    type: 'private',
    channelId: 'owner-openid',
    userId: 'owner-openid',
    content: '/将此群添加至白名单',
  })
  assert.equal(env.sent.length, 1)
  assert.match(String(env.sent[0].content), /仅可在群聊中使用/)
})
