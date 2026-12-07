import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMood } from '../../packages/modules/mood/state.ts'
import { normalize } from '../../src/core/config/index.ts'
import { moodReason } from '../../packages/modules/mood/context.ts'
import * as moodModule from '../../packages/modules/mood/index.ts'

const HOUR = 3600_000
const now = new Date(2026, 10, 4, 14, 0).getTime()
function setup(t, patch = {}, dsh) {
  const previous = process.env.AURABOT_DATA_DIR
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-mood-time-'))
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  t.mock.timers.enable({ apis: ['Date'], now })
  const cfg = normalize({ mood: { enabled: true, halfLifeHours: 24, ...patch }, model: { provider: 'p', model: 'm' } })
  return { mood: createMood({ getConfig: () => cfg, dsh }), cfg, file: join(dir, 'mood.json') }
}

test('心情理由记录发生时间，重启后按分钟/小时展示，三小时后隐藏', (t) => {
  const { mood, cfg, file } = setup(t)
  mood.nudge(30, '主人调侃她存图')
  const state = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(state.reasonAt, now)
  assert.equal(state.reasonAt, state.at)
  assert.match(mood.contextLine(), /1 分钟前因为主人调侃她存图/)
  t.mock.timers.setTime(now + 25 * 60_000)
  const restored = createMood({ getConfig: () => cfg })
  assert.match(restored.contextLine(), /25 分钟前因为主人调侃她存图/)
  t.mock.timers.setTime(now + 2 * HOUR)
  assert.match(restored.contextLine(), /2 小时前因为主人调侃她存图/)
  t.mock.timers.setTime(now + 3 * HOUR)
  assert.match(restored.contextLine(), /开心/)
  assert.doesNotMatch(restored.contextLine(), /因为|调侃|存图/)
})

test('内联心情标签说明明确列出五项主情绪与 delta 范围，且无额外模型轮次', (t) => {
  const { mood } = setup(t)
  const line = mood.contextLine()
  assert.match(line, /<mood delta="\+4" mood="happy" reason="简短原因" \/>/)
  assert.match(line, /happy\/warm\/calm\/down\/annoyed/)
  assert.match(line, /-15~\+15/)
  assert.match(line, /不会发给对方/)
})

test('内联标签 delta=0 且无情绪变动时不刷新旧理由，有实际波动时更新 reasonAt', (t) => {
  const { mood } = setup(t)
  mood.nudge(30, '被调侃了')
  t.mock.timers.setTime(now + HOUR)
  // 无标签或 delta=0 且未指定 mood 时不改理由时间
  assert.equal(mood.applyReplyTag('<message>嗯嗯</message>'), null)
  assert.equal(mood.applyReplyTag('<message>好</message><mood delta="0" reason="没波动" />'), null)
  assert.equal(mood.state().reasonAt, now)
  assert.match(mood.contextLine(), /1 小时前因为被调侃了/)
  t.mock.timers.setTime(now + 3 * HOUR)
  assert.doesNotMatch(mood.contextLine(), /因为|被调侃/)
  const applied = mood.applyReplyTag('<message>嘿嘿</message><mood delta="+5" mood="happy" reason="主人夸她" />')
  assert.ok(applied)
  assert.equal(mood.state().reasonAt, now + 3 * HOUR)
  assert.match(mood.contextLine(), /1 分钟前因为主人夸她/)
})

test('旧 mood.json 使用原 at，缺失或无效时间不把旧理由当作新事件', (t) => {
  const { mood, file } = setup(t)
  writeFileSync(file, JSON.stringify({ value: 95, at: now - HOUR, reason: '旧事', history: [] }))
  assert.match(mood.contextLine(), /1 小时前因为旧事/)
  writeFileSync(file, JSON.stringify({ value: 95, at: now - 4 * HOUR, reason: '旧事', history: [] }))
  assert.doesNotMatch(mood.contextLine(), /旧事|因为/)
  for (const reasonAt of [0, 'bad', now + 1]) {
    assert.equal(moodReason({ reason: '旧事', at: now, reasonAt }, 90, 60, now), '')
  }
  assert.equal(moodReason({ reason: '旧事' }, 90, 60, now), '')
})

test('心情衰减回基线、平常状态、关闭模块时都不注入理由，支持自定义基线', (t) => {
  const { mood, file, cfg } = setup(t, { base: 80, halfLifeHours: 0.01 })
  mood.nudge(15, '刚才的夸奖')
  t.mock.timers.setTime(now + HOUR)
  assert.equal(mood.current(), 80)
  assert.doesNotMatch(mood.contextLine(), /因为|夸奖/)
  cfg.mood.base = 60
  writeFileSync(file, JSON.stringify({ value: 60, at: Date.now(), reasonAt: Date.now(), reason: '旧事' }))
  assert.doesNotMatch(mood.contextLine(), /因为|旧事/, '基线附近只保留标签说明，不注入旧理由')
  assert.match(mood.contextLine(), /<mood delta=/)
  cfg.mood.enabled = false
  assert.equal(mood.contextLine(), '')
})

test('普通聊天和主动搭话共用有时效的心情提示，只放本轮消息，不注册上下文快照', (t) => {
  const { cfg } = setup(t)
  const handlers = new Map()
  const mood = moodModule.apply({ scope: { isActive: true }, root: { config: cfg, read: () => cfg }, logger: {}, harness: null,
    effect: () => {}, services: { has: () => false }, server: { get() {} },
    on: (event, handler) => handlers.set(event, handler),
    route: () => {},
    context: () => assert.fail('动态心情不得进入常驻上下文'),
  })
  mood.nudge(30, '被主人夸了', 'private:10001#qq/adapter-onebot')
  t.mock.timers.setTime(now + HOUR)
  for (const prompt of ['你好', '【系统提醒，不是主人说的话】想主动找主人说点什么']) {
    const content = [{ type: 'text', text: prompt }]
    const result = handlers.get('prompt')(content, { chat: { kind: 'private', chatId: 'private:10001#qq/adapter-onebot' } })
    assert.match(result.at(-1).text, /1 小时前因为被主人夸了/)
    assert.equal(content.length, 1)
    t.mock.timers.setTime(now + 3 * HOUR)
    assert.doesNotMatch(handlers.get('prompt')(content, { chat: { kind: 'private', chatId: 'private:10001#qq/adapter-onebot' } }).at(-1).text, /因为|被主人夸了/)
    t.mock.timers.setTime(now + HOUR)
  }
  const content = [{ type: 'text', text: '后台' }]
  assert.equal(handlers.get('prompt')(content, { chat: { kind: 'system' } }), content)
})
