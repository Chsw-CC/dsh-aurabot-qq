import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let runBuiltin
let createMutes
let normalize

before(async () => {
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-cmd-'))
  ;({ runBuiltin } = await import('../helpers/community-command-functions.js'))
  ;({ createMutes } = await import('../../src/chat/policy/mutes.ts'))
  ;({ normalize } = await import('../../src/core/config/index.ts'))
})

const PROFILE = JSON.stringify(['alpha', 'group', '555'])
const G = 'group:555#alpha/bot-a'
const P = 'private:u1#alpha/bot-a'
const grp = {
  kind: 'group',
  chatId: G,
  groupId: '555',
  userId: 'u1',
  platform: 'alpha',
  botId: 'bot-a',
}
const priv = {
  kind: 'private',
  chatId: P,
  groupId: '',
  userId: 'u1',
  platform: 'alpha',
  botId: 'bot-a',
}

function env() {
  let cfg = normalize({
    enabled: true,
    owners: [{ platform: 'alpha', userId: 'u1' }],
    allow: { groups: ['555'] },
  })
  const calls = []
  return {
    calls,
    cfg: () => cfg,
    e: {
      getConfig: () => cfg,
      setConfig: (next) => {
        cfg = normalize(next)
      },
      mutes: createMutes(),
      chat: {
        joinTopic: (r) => calls.push(['join', r]),
        leaveTopic: (r) => calls.push(['leave', r]),
        resetChat: (r) => calls.push(['reset', r]),
        stats: () => ({ received: 3, sent: 2 }),
        modelFor: () => null,
      },
      mood: { label: () => '开心' },
      memory: {
        add: (x) => {
          calls.push(['remember', x.text])
          return { ok: true }
        },
      },
      bot: () => null,
      commands: () => [
        {
          name: 'silent',
          aliases: ['闭嘴'],
          description: '闭嘴',
          authority: 5,
          module: 'commands',
        },
      ],
      ownerStillCurrent: () => true,
      reasoningFor: async () => null,
    },
  }
}

test('silent / active：按房间闭嘴，带分钟数会自己解除', async () => {
  const { e, calls } = env()
  assert.match(await runBuiltin('silent', '', grp, e), /不说话/)
  assert.equal(e.mutes.muted(G), true)
  assert.equal(e.mutes.muted(P), false, '只影响这个群')
  await runBuiltin('active', '', grp, e)
  assert.equal(e.mutes.muted(G), false)
  assert.deepEqual(calls, [
    ['leave', G],
    ['join', G],
  ])
  await runBuiltin('silent', '10', priv, e)
  assert.equal(e.mutes.muted(P), true)
  assert.equal(e.mutes.muted(P, Date.now() + 11 * 60_000), false, '10 分钟后自动解除')
})

test('quiet / chatty / normal 改这个群的插话频率', async () => {
  const { e, cfg } = env()
  await runBuiltin('quiet', '', grp, e)
  assert.equal(cfg().chatRooms[PROFILE].group.interjectChance, 0)
  const other = { ...grp, platform: 'beta', chatId: 'group:555#beta/bot-b' }
  assert.match(await runBuiltin('status', '', other, e), /主动加入话题：开；窗口内接话：开/)
  await runBuiltin('chatty', '', grp, e)
  assert.equal(cfg().chatRooms[PROFILE].group.interjectChance, 0.4)
  await runBuiltin('normal', '', grp, e)
  assert.equal(cfg().chatRooms[PROFILE], undefined)
  assert.match(await runBuiltin('quiet', '', priv, e), /要在群里用/)
})

test('off / on / status / remember / reset / help', async () => {
  const { e, cfg, calls } = env()
  await runBuiltin('off', '', priv, e)
  assert.equal(cfg().enabled, true, '聊天命令不能操作机器人总开关')
  await runBuiltin('on', '', priv, e)
  assert.equal(cfg().enabled, true)
  assert.match(
    await runBuiltin('status', '', grp, e),
    /心情：开心[\s\S]*主动加入话题：开；窗口内接话：开/,
  )
  assert.equal(await runBuiltin('remember', '我不吃香菜', priv, e), '记住了')
  await runBuiltin('reset', '', grp, e)
  assert.deepEqual(calls, [
    ['remember', '我不吃香菜'],
    ['reset', G],
  ])
  assert.match(await runBuiltin('help', '', priv, e), /\/silent（\/闭嘴）/)
})

test('remember 的人物归属跟随实际发出指令的账号', async () => {
  const { e } = env()
  let saved
  e.memory.add = (item) => {
    saved = item
    return { ok: true }
  }
  const chat = {
    ...priv,
    platform: 'satori',
    botId: 'second',
    userId: 'teacher',
    chatId: 'private:teacher#satori/second',
  }
  e.setConfig({
    ...e.getConfig(),
    owners: [
      ...e.getConfig().owners,
      { platform: chat.platform, botId: chat.botId, userId: chat.userId },
    ],
  })
  await runBuiltin('remember', '我偏爱绿茶', chat, e)
  assert.equal(saved.about, chat.userId)
  assert.equal(saved.chatId, chat.chatId)
})

test('群命令覆盖新开关，normal 恢复继承，status 显示实际策略', async () => {
  const { e, cfg } = env()
  e.setConfig({
    ...cfg(),
    group: {
      ...cfg().group,
      overrides: { 555: { proactiveEnabled: false, engagedEnabled: true } },
    },
  })
  assert.match(await runBuiltin('status', '', grp, e), /主动加入话题：关；窗口内接话：开/)
  await runBuiltin('quiet', '', grp, e)
  assert.match(await runBuiltin('status', '', grp, e), /主动加入话题：关；窗口内接话：关/)
  await runBuiltin('chatty', '', grp, e)
  assert.equal(cfg().chatRooms[PROFILE].group.proactiveEnabled, true)
  await runBuiltin('normal', '', grp, e)
  assert.equal(cfg().chatRooms[PROFILE], undefined)
  assert.match(await runBuiltin('status', '', grp, e), /主动加入话题：关；窗口内接话：开/)
})

test('inspect 分别返回平台、消息、频道、群组、用户及机器人标识', async () => {
  const { e } = env()
  const message = {
    ...grp,
    messageId: 'msg-4',
    channelId: 'sub-channel',
    guildId: 'guild',
    selfId: 'bot-account',
  }
  const details = await runBuiltin('inspect', '', message, e)
  assert.deepEqual(details.split('\n'), [
    '平台名：alpha',
    '消息 ID：msg-4',
    '频道 ID：sub-channel',
    '群组 ID：guild',
    '用户 ID：u1',
    '自身 ID：bot-account',
  ])
  assert.match(
    await runBuiltin('inspect', '', { ...message, kind: 'private', guildId: undefined }, e),
    /群组 ID：无/,
  )
})
