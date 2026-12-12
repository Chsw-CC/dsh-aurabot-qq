import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createHub } from '../../packages/modules/chat/index.ts'
import { roomKey } from '../../src/core/bot/room.ts'
import { normalize } from '../../src/core/config/index.ts'
import { Session } from '../../src/core/pipeline/session.ts'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'

test('同账号同号的群和频道保留不同的上下文、工具目标和回复', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-channel-'))
  process.env.AURABOT_DATA_DIR = root
  process.env.AURABOT_WORKSPACE = join(root, 'workspace')
  t.after(() => {
    delete process.env.AURABOT_DATA_DIR
    delete process.env.AURABOT_WORKSPACE
  })
  const channelId = 'space/蓝#42'
  const actor = '@alice:chat'
  const scope = { platform: 'matrix', botId: 'work' }
  const cfg = normalize({
    enabled: true,
    setupDone: true,
    inboundAccess: { groups: [{ ...scope, id: channelId }] },
    merge: { enabled: false },
    voice: { enabled: false },
    stickers: { enabled: false },
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent = [],
    targets = [],
    errors = []
  const log = (...args) => errors.push(args.join(' '))
  const bot = {
    platform: scope.platform,
    id: scope.botId,
    selfId: '@bot:chat',
    status: 'online',
    supports: () => false,
    getFriendList: async () => [],
    getGuildMemberList: async () => [],
    getChannel: async () => ({ id: channelId }),
    getGuildList: async () => [],
    sendMessage: async (id, content) => {
      sent.push({ id, content })
      return { message_id: String(sent.length) }
    },
    sendPrivateMessage: async () => {
      throw Error('频道回复被送去了私聊')
    },
  }
  const fake = createFakeDsh({ brain: async () => '<message>收到这条消息</message>' })
  const hub = createHub({
    scope,
    bot: () => bot,
    dsh: fake.ctx,
    getConfig: () => cfg,
    log: { info: log, debug: log, warn: log, error: log },
    buildTools: (where) => {
      if (where.target) targets.push(where.target)
      return []
    },
  })
  fake.ctx.on('session/event', hub.onSessionEvent)
  t.after(() => {
    hub.dispose()
    fake.dispose()
    cleanupDir(root)
  })
  for (const [i, type] of ['group', 'channel'].entries()) {
    const text = type === 'group' ? '话题甲' : '话题乙'
    const session = new Session({
      bot,
      type,
      channelId,
      userId: actor,
      content: text,
      messageId: 'same-message-id',
      elements: [
        { type: 'at', attrs: { id: bot.selfId } },
        { type: 'text', attrs: { content: text } },
      ],
    })
    await hub.onMessage(session)
    t.mock.timers.tick(15001)
    for (let n = 0; n < 100 && sent.length <= i; n++) await delay(25)
    assert.equal(sent.length, i + 1, errors.join('\n'))
    assert.equal(sent[i].id, channelId)
    assert.ok(
      targets.some(
        (target) =>
          target.platform === scope.platform &&
          target.botId === bot.id &&
          target.type === type &&
          target.id === channelId,
      ),
    )
  }
  const sessions = hub.sessions()
  const group = sessions[roomKey({ ...scope, type: 'group', id: channelId })]
  const channel = sessions[roomKey({ ...scope, type: 'channel', id: channelId })]
  assert.ok(group && channel)
  assert.notEqual(group.sessionId, channel.sessionId)
  assert.match(fake.turns[1].userText, /话题乙/)
  assert.doesNotMatch(fake.turns[1].userText, /话题甲/)
})
