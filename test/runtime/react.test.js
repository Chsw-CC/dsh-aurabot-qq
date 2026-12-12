import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHub } from '../helpers/hub.js'
import { normalize } from '../../src/core/config/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

const ON = { stickers: { enabled: true, react: true, reactChance: 1, reactMaxPerHour: 10 } }

function setup(
  t,
  patch = {},
  { failure = false, supported = true, reactionFormat = 'qq-face' } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-react-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const calls = []
  const logs = []
  const cfg = normalize({ enabled: true, workspaceDir: dir, ...patch })
  const hub = createHub({
    dsh: {},
    getConfig: () => cfg,
    log: Object.fromEntries(
      ['info', 'warn', 'debug', 'error'].map((k) => [k, (...v) => logs.push(v.join(' '))]),
    ),
    onebot: {
      bot: {
        reactionFormat,
        supports: () => supported,
        async createReaction(channelId, messageId, emoji) {
          calls.push({ channelId, messageId, emoji })
          if (failure) throw new Error('网关炸了')
        },
      },
    },
  })
  t.after(() => {
    hub.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  return { hub, cfg, logs, reacts: () => calls }
}

const msg = { kind: 'group', chatId: 'group:1#qq/adapter-onebot', messageId: '1001' }

test('默认配置不主动贴表情（升级不改变现有用户的行为）', async (t) => {
  const s = setup(t)
  assert.equal(s.cfg.stickers.react, true)
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 0)
})

test('概率也不从 autoChance 取值，默认是独立的 0%', async (t) => {
  const s = setup(t, { stickers: { enabled: true, autoChance: 0.35 } })
  assert.equal(s.cfg.stickers.reactChance, 0)
})

test('QQ 私聊不会主动贴表情，显式关闭也会保留', async (t) => {
  const s = setup(t, ON)
  await s.hub.maybeReact({ ...msg, kind: 'private', chatId: 'private:1#qq/adapter-onebot' })
  assert.equal(s.reacts().length, 0)
  assert.equal(normalize({ stickers: { react: false } }).stickers.react, false)
})

test('打开开关后按自己的概率贴一次', async (t) => {
  const s = setup(t, ON)
  await s.hub.maybeReact(msg)
  const calls = s.reacts()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].messageId, '1001')
  assert.equal(calls[0].channelId, '1')
  assert.match(String(calls[0].emoji), /^\d{1,3}$/)
})

test('Telegram 与 Satori 表态使用 Unicode 表情', async (t) => {
  const s = setup(t, ON, { reactionFormat: 'emoji' })
  await s.hub.maybeReact(msg)
  assert.match(s.reacts()[0].emoji, /^(👍|❤|🔥|🎉|👏)$/u)
})

test('适配器未提供表态能力时跳过', async (t) => {
  const s = setup(t, ON, { supported: false })
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 0)
})

test('总开关关掉：什么都不做', async (t) => {
  const s = setup(t, { ...ON, enabled: false })
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 0)
})

test('概率设成 0 就不贴', async (t) => {
  const s = setup(t, { stickers: { enabled: true, react: true, reactChance: 0 } })
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 0)
})

test('每小时上限之内只贴这么多次', async (t) => {
  const s = setup(t, {
    stickers: { enabled: true, react: true, reactChance: 1, reactMaxPerHour: 1 },
  })
  await s.hub.maybeReact(msg)
  await s.hub.maybeReact(msg)
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 1)
})

test('上限是 0 就一次都不贴', async (t) => {
  const s = setup(t, {
    stickers: { enabled: true, react: true, reactChance: 1, reactMaxPerHour: 0 },
  })
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 0)
})

test('没有消息编号（自己发的、系统消息）不贴', async (t) => {
  const s = setup(t, ON)
  await s.hub.maybeReact({ chatId: 'private:1#qq/adapter-onebot', messageId: '0' })
  await s.hub.maybeReact({ chatId: 'private:1#qq/adapter-onebot' })
  assert.equal(s.reacts().length, 0)
})

test('网关出错不影响主流程', async (t) => {
  const s = setup(t, ON, { failure: true })
  await s.hub.maybeReact(msg)
  assert.equal(s.reacts().length, 1)
  assert.ok(
    s.logs.some((l) => l.includes('贴表情失败')),
    s.logs.join('\n'),
  )
})
