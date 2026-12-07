import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseMoodTag, stripMoodTags } from '../../src/chat/reply/format/mood-tag.ts'
import { parseReply } from '../../src/chat/reply/format/parse.ts'
import { createMood } from '../../packages/modules/mood/state.ts'
import * as moodStateExports from '../../packages/modules/mood/state.ts'
import { normalize } from '../../src/core/config/index.ts'
import { tempV2Dir } from '../helpers/v2-data.js'

test('parseMoodTag：解析属性、钳制 delta、忽略代码块内示例并取最后一个标签', () => {
  assert.deepEqual(
    parseMoodTag('<message>好开心呀</message>\n<mood delta="+6" mood="happy" reason="主人夸了我" />'),
    { delta: 6, mood: 'happy', reason: '主人夸了我' },
  )
  assert.deepEqual(
    parseMoodTag("<message>哼</message><mood delta='-99' mood='annoyed' reason='被无视了'/>"),
    { delta: -15, mood: 'annoyed', reason: '被无视了' },
  )
  // 代码块或行内代码中的示例标签不误触发
  assert.equal(
    parseMoodTag('你可以这样写：`<mood delta="+10" mood="happy" reason="示例" />`'),
    null,
  )
  assert.equal(
    parseMoodTag('```xml\n<mood delta="+10" mood="happy" reason="代码块示例" />\n```'),
    null,
  )
  // 多个标签时取最后一个
  assert.deepEqual(
    parseMoodTag('<mood delta="+3" mood="warm" reason="前" />\n<mood delta="+9" mood="happy" reason="后" />'),
    { delta: 9, mood: 'happy', reason: '后' },
  )
})

test('stripMoodTags 与 parseReply：出站气泡绝不泄露 <mood .../> 标签，代码块内示例原样保留', () => {
  const raw = '<message>哈哈太好了！</message>\n<mood delta="+8" mood="happy" reason="聊天开心" />'
  assert.equal(stripMoodTags(raw).trim(), '<message>哈哈太好了！</message>')
  const parsed = parseReply(raw)
  assert.equal(parsed.silent, false)
  assert.equal(parsed.items.length, 1)
  assert.equal(parsed.items[0].value, '哈哈太好了！')
  assert.ok(!String(parsed.items[0].value).includes('<mood'))

  // 静默回复附带心情标签：解析为 silent=true（不发送任何消息）
  const silentRaw = '[沉默]\n<mood delta="-10" mood="annoyed" reason="刷屏烦躁" />'
  assert.deepEqual(parseReply(silentRaw), { silent: true, items: [] })

  // 代码围栏内的标签示例保留
  const fenced = '```xml\n<mood delta="+4" mood="happy" reason="doc" />\n```'
  assert.match(stripMoodTags(fenced), /<mood delta="\+4"/)
})

test('心情模块已彻底移除正则打分与额外模型回合，统一走内联标签与五项主情绪', (t) => {
  assert.equal('scoreText' in moodStateExports, false, '应移除 scoreText 正则打分')
  assert.equal('parseMoodJudge' in moodStateExports, false, '应移除额外轮次的 parseMoodJudge')

  const previous = process.env.AURABOT_DATA_DIR
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-mood-inline-'))
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })

  const cfg = normalize({})
  assert.equal('judge' in cfg.mood, false, '默认配置不再包含 mood.judge')
  const mood = createMood({ getConfig: () => cfg })
  assert.equal(typeof mood.observe, 'undefined', '应移除正则 observe')
  assert.equal(typeof mood.judge, 'undefined', '应移除额外 LLM 轮次 judge')

  const initial = mood.current()
  mood.applyReplyTag('<message>早安呀</message>\n<mood delta="+7" mood="warm" reason="互相道早安" />', {
    chatId: 'private:10001#qq/adapter-onebot',
  })
  assert.equal(mood.current(), initial + 7)
  assert.equal(mood.state().emotionTop?.key, 'warm')
  assert.equal(mood.state().reason, '互相道早安')
})
