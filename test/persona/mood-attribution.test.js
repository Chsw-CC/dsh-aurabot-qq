import { tempV2Dir } from '../helpers/v2-data.js'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMood } from '../../packages/modules/mood/state.ts'
import { normalize } from '../../src/core/config/index.ts'
import * as moodModule from '../../packages/modules/mood/index.ts'

const now = new Date(2026, 10, 4, 14, 0).getTime()

function setup(t, patch = {}, dsh) {
  const previous = process.env.AURABOT_DATA_DIR
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-mood-attribution-'))
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  t.mock.timers.enable({ apis: ['Date'], now })
  const cfg = normalize({
    ownerName: '若青木',
    mood: { enabled: true, halfLifeHours: 24, ...patch },
    model: { provider: 'p', model: 'm' },
  })
  return { mood: createMood({ getConfig: () => cfg, dsh }), cfg, file: join(dir, 'mood.json') }
}

test('内联心情标签记下的原因只在产生它的聊天里出现', (t) => {
  const { mood } = setup(t)
  const res = mood.applyReplyTag(
    '<message>嘿嘿谢谢！</message>\n<mood delta="+12" mood="happy" reason="小明夸了我" />',
    { chatId: 'group:777#qq/adapter-onebot' },
  )
  assert.ok(res)
  const state = mood.state()
  assert.equal(state.reasonChat, 'group:777#qq/adapter-onebot')
  assert.equal(state.history[0].chatId, 'group:777#qq/adapter-onebot')
  assert.equal(state.reason, '小明夸了我')
  assert.equal(state.emotionTop?.key, 'happy')
  assert.match(
    mood.contextLine({ kind: 'group', chatId: 'group:777#qq/adapter-onebot' }),
    /1 分钟前因为小明夸了我/,
  )
  assert.doesNotMatch(
    mood.contextLine({ kind: 'private', chatId: 'private:20002#qq/adapter-onebot' }),
    /因为|小明/,
  )
  assert.match(
    mood.contextLine({ kind: 'private', chatId: 'private:20002#qq/adapter-onebot' }),
    /心情不错|超开心/,
  )
})

test('不同聊天的内联心情标签各自归属，不串到别的私聊', (t) => {
  const { mood } = setup(t)
  mood.applyReplyTag(
    '<message>嘿嘿</message><mood delta="+10" mood="warm" reason="被主人夸了" />',
    {
      chatId: 'private:10001#qq/adapter-onebot',
    },
  )
  assert.equal(mood.state().reasonChat, 'private:10001#qq/adapter-onebot')
  assert.match(
    mood.contextLine({ kind: 'private', chatId: 'private:10001#qq/adapter-onebot' }),
    /因为被主人夸了/,
  )
  assert.doesNotMatch(
    mood.contextLine({ kind: 'private', chatId: 'private:20002#qq/adapter-onebot' }),
    /因为|被主人夸了/,
  )
})

test('旧存档没有来源聊天：按聊天注入时不猜原因，面板/无 chat 调用仍可看到旧理由', (t) => {
  const { mood, file } = setup(t)
  writeFileSync(file, JSON.stringify({ value: 90, at: now - 60_000, reason: '旧事', history: [] }))
  assert.match(mood.contextLine(), /因为旧事/)
  assert.doesNotMatch(
    mood.contextLine({ kind: 'private', chatId: 'private:10001#qq/adapter-onebot' }),
    /因为|旧事/,
  )
})

test('模块事件从模型原始回复读取内联心情标签：主人私聊的原因不会出现在别人的私聊或群里，且入站不再走正则匹配', (t) => {
  const { cfg } = setup(t)
  const handlers = new Map()
  const reminders = []
  const mood = moodModule.apply({
    scope: { isActive: true },
    root: { config: cfg, read: () => cfg },
    logger: {},
    harness: null,
    effect: () => {},
    services: { has: () => false },
    server: { get() {} },
    on: (event, handler) => handlers.set(event, handler),
    prompt: { context: (_, fn) => reminders.push(fn) },
    route: () => {},
  })
  const activity = handlers.get('activity')
  const promptOf = (chat) =>
    reminders
      .map((fn) => fn({ chat }))
      .filter(Boolean)
      .join('\n')
  const initialValue = mood.current()

  activity({
    kind: 'in',
    chatId: 'private:10001#qq/adapter-onebot',
    userId: '10001',
    nickname: '若青木',
    text: '谢谢你，真棒',
    direct: true,
    owner: true,
  })
  assert.equal(mood.current(), initialValue)

  activity({
    kind: 'out',
    chatId: 'private:10001#qq/adapter-onebot',
    rawReply:
      '<message>嘿嘿谢谢夸奖</message>\n<mood delta="+12" mood="happy" reason="被主人夸奖了" />',
  })
  assert.equal(mood.state().reason, '被主人夸奖了')
  assert.match(
    promptOf({ kind: 'private', chatId: 'private:10001#qq/adapter-onebot' }),
    /因为被主人夸奖了/,
  )
  assert.doesNotMatch(
    promptOf({ kind: 'private', chatId: 'private:20002#qq/adapter-onebot' }),
    /因为|被主人夸奖了/,
  )
  assert.doesNotMatch(
    promptOf({ kind: 'group', chatId: 'group:888#qq/adapter-onebot' }),
    /因为|被主人夸奖了/,
  )

  mood.nudge(-20, '铺垫低落', 'group:888#qq/adapter-onebot')
  activity({
    kind: 'mood',
    chatId: 'group:888#qq/adapter-onebot',
    rawReply: '[沉默]\n<mood delta="-15" mood="annoyed" reason="群里有人乱刷屏" />',
  })
  assert.equal(mood.state().reason, '群里有人乱刷屏')
  assert.match(
    promptOf({ kind: 'group', chatId: 'group:888#qq/adapter-onebot' }),
    /因为群里有人乱刷屏/,
  )
  assert.doesNotMatch(
    promptOf({ kind: 'private', chatId: 'private:10001#qq/adapter-onebot' }),
    /乱刷屏/,
  )
})
