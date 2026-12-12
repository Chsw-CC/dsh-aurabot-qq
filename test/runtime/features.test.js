import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moodLabel, decayed } from '../../packages/modules/mood/state.ts'
import { matchSticker, pickForReply } from '../../packages/modules/stickers/store.ts'
import { join } from 'node:path'

test('心情：半衰期回落与分值标签', () => {
  assert.equal(Math.round(decayed(100, 0, 3, 3 * 3600_000)), 80)
  assert.equal(moodLabel(90), '超开心')
  assert.equal(moodLabel(20), '不太开心')
})

test('表情匹配：按名字和标签', () => {
  const items = [
    { md5: 'a', name: '委屈巴巴的小猫', tags: ['委屈'] },
    { md5: 'b', name: '得意叉腰', tags: ['开心'] },
  ]
  assert.equal(matchSticker(items, '委屈').md5, 'a')
  assert.equal(matchSticker(items, '开心').md5, 'b')
  assert.equal(matchSticker(items, '完全无关xyz'), null)
  assert.equal(pickForReply(items, '哼 好委屈').md5, 'a')
})

test('WAV 转 16kHz 单声道（给 DSH 语音识别）', async () => {
  const { buildWav, parseWav, toMono16k } = await import('../../src/core/message/media/wav.ts')

  const frames = 24000
  const pcm = Buffer.alloc(frames * 4)
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.sin(i / 10) * 8000)
    pcm.writeInt16LE(v, i * 4)
    pcm.writeInt16LE(v, i * 4 + 2)
  }
  const head = buildWav(new Int16Array(0), 48000)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(48000 * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt32LE(pcm.length, 40)
  head.writeUInt32LE(36 + pcm.length, 4)
  const out = parseWav(toMono16k(Buffer.concat([head, pcm])))
  assert.equal(out.rate, 16000)
  assert.equal(out.channels, 1)
  assert.equal(out.bits, 16)
  assert.equal(out.data.length / 2, 8000)
})

test('记忆检索：切词、相关度、去重', async () => {
  const { tokenize, buildIndex, search, similarity } = await import(
    '../../packages/modules/memory/engine/index.ts'
  )
  assert.deepEqual(tokenize('喜欢吃白米饭'), ['喜欢', '欢吃', '吃白', '白米', '米饭'])
  const items = [
    { id: 'a', text: '主人最爱吃白米饭', importance: 0.8, at: Date.now() },
    { id: 'b', text: '主人周末喜欢打游戏', importance: 0.5, at: Date.now() },
    { id: 'c', text: '小明养了一只橘猫', importance: 0.5, at: Date.now(), about: '123' },
  ]
  const idx = buildIndex(items)
  assert.equal(search(idx, '中午吃米饭吗')[0].it.id, 'a')
  assert.equal(search(idx, '今天打游戏')[0].it.id, 'b')
  assert.deepEqual(
    search(idx, '你好', { about: '123' }),
    [],
    '和这句话无关的不因为关于这个人就想起来',
  )
  assert.ok(
    search(idx, '橘猫', { about: '123' })[0].score > search(idx, '橘猫')[0].score,
    '关于当前说话人的记忆有加权',
  )
  assert.equal(search(idx, '量子力学').length, 0)
  assert.ok(similarity('主人最爱吃白米饭', '主人最爱吃白米饭了') > 0.6)
})

test('心情：通过内联标签与 nudge 驱动状态；心情明显时每轮带上说话方式；影响表情和插话', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-mood-'))
  try {
    const { createMood, moodEffects } = await import('../../packages/modules/mood/state.ts')
    const { normalize } = await import('../../src/core/config/index.ts')
    const m = createMood({ getConfig: () => normalize({}) })
    for (let i = 0; i < 3; i++) {
      m.applyReplyTag(
        '<message>嘿嘿</message>\n<mood delta="+12" mood="happy" reason="聊得很开心" />',
      )
    }
    assert.equal(m.label(), '超开心')
    const line = m.contextLine()
    assert.match(line, /超开心/)
    assert.match(line, /话多/)
    assert.equal(m.contextLine(), line, '不是只提醒一次，每轮都在')
    assert.ok(m.effects().sticker > 1 && m.effects().chatty > 1)
    assert.equal(m.state().history.length, 3)
    m.nudge(-80, '被凶了')
    assert.match(m.contextLine(), /小脾气/)
    assert.ok(m.effects().sticker < 1 && m.effects().delay > 1)

    assert.equal(moodEffects(60).sticker, 1)
    const m2 = createMood({ getConfig: () => normalize({ mood: { enabled: false } }) })
    assert.equal(m2.contextLine(), '')
  } finally {
    process.env.AURABOT_DATA_DIR = prev
  }
})

test('表情库上限：只清偷来的、最少用的、最老的', async () => {
  const { pickEvict } = await import('../../packages/modules/stickers/store.ts')
  const items = [
    { md5: 'a', from: 'group:1#qq/adapter-onebot', uses: 3, at: 1 },
    { md5: 'b', from: 'group:1#qq/adapter-onebot', uses: 0, at: 5 },
    { md5: 'c', from: 'group:1#qq/adapter-onebot', uses: 0, at: 2 },
    { md5: 'd', from: 'manual', uses: 0, at: 0 },
  ]
  assert.equal(pickEvict(items).md5, 'c')
  assert.equal(pickEvict([{ md5: 'd', from: 'manual' }]), null, '你自己加的不清')
})

test('内联心情标签：钳制 delta、解析五主情绪、无标签不改变心情', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-judge-'))
  try {
    const { createMood } = await import('../../packages/modules/mood/state.ts')
    const { parseMoodTag, stripMoodTags } = await import('../../src/chat/reply/format/mood-tag.ts')
    const { normalize } = await import('../../src/core/config/index.ts')
    assert.deepEqual(
      parseMoodTag('<message>好呀</message>\n<mood delta="+30" mood="happy" reason="被夸了" />'),
      {
        delta: 15,
        mood: 'happy',
        reason: '被夸了',
      },
    )
    assert.equal(parseMoodTag('没有标签的普通回复'), null)
    assert.equal(
      stripMoodTags(
        '<message>好呀</message>\n<mood delta="+5" mood="happy" reason="开心" />',
      ).trim(),
      '<message>好呀</message>',
    )
    const cfg = normalize({})
    const m = createMood({ getConfig: () => cfg })
    const v0 = m.current()
    assert.equal(m.applyReplyTag('<message>嗯嗯</message>'), null)
    assert.equal(m.current(), v0)
    m.applyReplyTag(
      '<message>我也想你</message>\n<mood delta="+8" mood="warm" reason="主人惦记她" />',
    )
    assert.equal(m.current(), v0 + 8)
    assert.equal(m.state().emotionTop?.key, 'warm')
  } finally {
    process.env.AURABOT_DATA_DIR = prev
  }
})

test('语音：语速 / 音调只认 ±N% 和 ±NHz，写着玩的和超范围的都回落/夹回来', async () => {
  const { normalize } = await import('../../src/core/config/index.ts')
  const v = (voice) => normalize({ voice }).voice

  assert.equal(v({ pitch: '+20Hz' }).pitch, '+20Hz')
  assert.equal(v({ pitch: '20Hz' }).pitch, '+20Hz', '没写正负号也当正')
  assert.equal(v({ pitch: '-10hz' }).pitch, '-10Hz', '大小写不敏感')
  assert.equal(v({ pitch: '999Hz' }).pitch, '+80Hz', '超范围夹到 ±80Hz（滑条上限）')
  assert.equal(v({ pitch: '-999Hz' }).pitch, '-80Hz')
  assert.equal(v({ pitch: '+80Hz' }).pitch, '+80Hz', '边界值保留')
  assert.equal(v({ pitch: '大声点' }).pitch, '+0Hz', '乱写的回落默认')
  assert.equal(v({ pitch: '' }).pitch, '+0Hz')
  assert.equal(v({ pitch: '+0Hz' }).pitch, '+0Hz', '0 也要带正号，否则下拉框对不上选项')
  assert.equal(v({ pitch: '0Hz' }).pitch, '+0Hz', '缺正号的补上')

  assert.equal(v({ rate: '+10%' }).rate, '+10%')
  assert.equal(v({ rate: '-5%' }).rate, '-5%')
  assert.equal(v({ rate: '999%' }).rate, '+50%')
  assert.equal(v({ rate: '快一点' }).rate, '+0%')
  assert.equal(v({ rate: '+0%' }).rate, '+0%', '正常语速也要带正号')
  assert.equal(v({ rate: '0%' }).rate, '+0%')
})
