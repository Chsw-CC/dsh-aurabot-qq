import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chatToolsFor } from '../helpers/chat-tools.js'
import { createHub } from '../helpers/hub.js'
import { hasInvalidVoiceMarkup } from '../../src/chat/reply/index.ts'
import { normalize } from '../../src/core/config/index.ts'
import { scopeCoreForModule } from '../../src/core/module/index.ts'
import { OneBotError } from '../../packages/adapters/qq/onebot-v11/src/client.ts'
import { cleanupDir } from '../helpers/cleanup.js'
import { h } from '../../src/core/message/element/element.ts'

function access(groups, privateUsers = []) {
  const rule = (id) => ({ platform: 'qq', botId: 'adapter-onebot', id })
  return { groups: groups.map(rule), privateUsers: privateUsers.map(rule) }
}

function setup(
  t,
  {
    patch = {},
    synthFails = false,
    sendFails = false,
    outbox,
    hooks,
    level = 'full',
    kind = 'private',
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-cross-voice-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const file = join(dir, 'voice.wav')
  writeFileSync(file, 'test audio')
  const calls = [],
    spoken = []
  const cfg = normalize({
    enabled: true,
    owners: [{ platform: 'qq', userId: '1' }],
    inboundAccess: access(['9']),
    workspaceDir: dir,
    voice: { enabled: true, autoChance: 0 },
    stickers: { enabled: false },
    ...patch,
  })
  const onebot = {
    async call(action, params) {
      calls.push({ action, params })
      if (sendFails) throw sendFails
      return { message_id: calls.length }
    },
  }
  const hub = createHub({
    dsh: {},
    getConfig: () => cfg,
    onebot,
    outbox,
    hooks,
    log: Object.fromEntries(['info', 'warn', 'debug', 'error'].map((k) => [k, () => {}])),
    stickers: {
      match: () => null,
      segmentFor: () => null,
      pickForReply: () => null,
      markUsed: () => {},
    },
    moodEffects: () => ({ voice: 1, sticker: 1, delay: 0 }),
    tts: {
      async speak(text) {
        spoken.push(text)
        if (synthFails) throw new Error('secret/local/path')
        return { file, engine: 'test' }
      },
    },
  })
  const tool = chatToolsFor({
    config: cfg,
    hub: scopeCoreForModule({ hub }, 'chat-tools').hub,
    where: { kind, level, id: kind === 'private' ? '1' : '8' },
  }).find((x) => x.name === 'aura-tool-send_message')
  t.after(() => {
    hub.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  return { tool, hub, calls, spoken }
}
const types = (s) => s.calls.flatMap((c) => c.params.message || []).map((x) => x.type)
const send = (s, args) => s.tool.execute({ target: 'group:9#qq/adapter-onebot', ...args })

test('发送消息仅在当前账号能合成并投递语音时提供 voice 参数，文字始终可用', () => {
  const tts = { speak() {}, configured: (chatId) => chatId === 'private:1#qq/adapter-onebot' }
  function parameters(voice, enabled = true, capable = true) {
    const tools = chatToolsFor({
      config: normalize({ voice: { enabled } }),
      services: { voice },
      bot: { supports: (type) => type !== 'voice' || capable },
    })
    return tools.find((tool) => tool.name === 'aura-tool-send_message').parameters.properties
  }
  assert.ok(parameters(tts).voice)
  for (const properties of [
    parameters(undefined),
    parameters(tts, false),
    parameters(tts, true, false),
    parameters({ ...tts, configured: () => false }),
  ]) {
    assert.ok(properties.text)
    assert.equal(properties.voice, undefined)
    assert.doesNotMatch(properties.text.description, /voice/)
  }
})

test('voice=true 长正文直接发到目标群，不依赖标签和300字兜底，也不改变下一次私聊', async (t) => {
  const s = setup(t)
  const body = Array.from({ length: 30 }, (_, i) => `第${i + 1}点，给群里的朋友解释一下。`).join('')
  assert.ok(body.length > 300)
  const r = await send(s, { text: body, voice: true })
  assert.equal(r.ok, true)
  assert.deepEqual(r.sentTypes, ['voice'])
  assert.match(r.message, /已发送：语音/)
  assert.equal(String(s.calls[0].params.group_id), '9')
  assert.equal(s.spoken[0], body)
  await s.hub.deliver('private:1#qq/adapter-onebot', '群里的事情处理好了')
  assert.deepEqual(types(s), ['record', 'text'])
})

test('旧的正确语音标签仍可发送，普通文字不变', async (t) => {
  const s = setup(t)
  assert.deepEqual((await send(s, { text: '<voice>晚上好</voice>' })).sentTypes, ['voice'])
  assert.deepEqual((await send(s, { text: '晚上好', voice: false })).sentTypes, ['text'])
})

test('原始错误闭合标签在发送前拒绝；改用voice=true后同一工具仍能正常发送', async (t) => {
  const s = setup(t)
  const r = await send(s, { text: '<voice>这个罐头是什么</</text>' })
  assert.equal(r.ok, false)
  assert.match(r.message, /还没有发送/)
  assert.equal(s.calls.length, 0)
  assert.equal(s.spoken.length, 0)
  assert.equal((await send(s, { text: '这个罐头是什么', voice: true })).ok, true)
})

test('半条正确半条错误时不先发第一条；嵌套、跨气泡、缺结束及大小写错误都拦下', async (t) => {
  const s = setup(t)
  for (const text of [
    '先发这句|||<voice>坏了',
    '<voice>一<voice>二</voice></voice>',
    '<voice>一|||二</voice>',
    '你好</voice>',
    '<VOICE>你好</VOICE>',
    '<voice><VOICE>你好</VOICE></voice>',
    '<voice 你好',
  ]) {
    assert.equal((await send(s, { text })).ok, false, text)
  }
  assert.equal(s.calls.length, 0)
})

test('语音标签校验不拦代码示例、普通尖括号或正确混排', () => {
  for (const text of [
    '示例：`<voice>`',
    '```xml\n<voice>\n```',
    'a < b',
    '<b>正文</b>',
    '你好|||<voice>晚安</voice>',
    '<voice>一</voice><voice>二</voice>',
  ])
    assert.equal(hasInvalidVoiceMarkup(text), false, text)
})

test('显式语音参数只收布尔值和正文；不把标签或分隔符念出来', async (t) => {
  const s = setup(t)
  for (const args of [
    { voice: 'true', text: '你好' },
    { voice: true, text: '<voice>你好</voice>' },
    { voice: true, text: '你好|||晚安' },
  ])
    assert.equal((await send(s, args)).ok, false)
  assert.equal(s.calls.length, 0)
})

for (const scenario of ['合成失败', '语音关闭'])
  test(`${scenario}改发文字时回执不能声称语音成功`, async (t) => {
    const s = setup(
      t,
      scenario === '合成失败' ? { synthFails: true } : { patch: { voice: { enabled: false } } },
    )
    const r = await send(s, { text: '晚上好', voice: true })
    assert.equal(r.ok, true)
    assert.deepEqual(types(s), ['text'])
    assert.deepEqual(r.sentTypes, ['text'])
    assert.match(r.message, /没有发出语音/)
    assert.doesNotMatch(r.message, /secret|local\/path/)
  })

test('发送超时不重复发送、不回退文字、不误报成功', async (t) => {
  const s = setup(t, { sendFails: new Error('timeout secret/local/path') })
  const r = await send(s, { text: '晚上好', voice: true })
  assert.equal(r.ok, false)
  assert.equal(s.calls.length, 1)
  assert.deepEqual(r.sentTypes, [])
  assert.match(r.message, /未确认/)
  assert.doesNotMatch(r.message, /secret|local\/path/)
})

test('入补发队列不是已经送达，不诱导重复发送', async (t) => {
  const queued = []
  const s = setup(t, {
    sendFails: new OneBotError('send_group_msg', { status: 'failed', message: 'offline' }),
    outbox: {
      add(x) {
        queued.push(x)
        return { ok: true, id: 'q1' }
      },
    },
  })
  const r = await send(s, { text: '晚上好', voice: true })
  assert.equal(r.ok, true)
  assert.deepEqual(r.sentTypes, [])
  assert.deepEqual(r.queuedTypes, ['voice'])
  assert.match(r.message, /尚未确认送达/)
  assert.equal(queued.length, 1)
})

for (const patch of [{ enabled: false }])
  test(`没真实发送时不能报成功 ${JSON.stringify(patch)}`, async (t) => {
    const s = setup(t, { patch })
    const r = await send(s, { text: '晚上好' })
    assert.equal(r.ok, false)
    assert.equal(s.calls.length, 0)
  })

test('回执以最终出站段为准：发送钩子将语音换成文字', async (t) => {
  const s = setup(t, { hooks: { send: () => [h.text('替换后的文字')] } })
  const r = await send(s, { text: '晚上好', voice: true })
  assert.deepEqual(r.sentTypes, ['text'])
  assert.match(r.message, /没有发出语音/)
})

test('发送钩子拦下时不能报成功', async (t) => {
  const s = setup(t, { hooks: { send: () => null } })
  assert.equal((await send(s, { text: '晚上好', voice: true })).ok, false)
  assert.equal(s.calls.length, 0)
})

test('白名单、当前聊天限制和群聊主人权限保持生效', async (t) => {
  const s = setup(t)
  assert.equal(
    (await s.tool.execute({ target: 'group:99#qq/adapter-onebot', text: '晚上好', voice: true }))
      .ok,
    false,
  )
  assert.equal(
    (await s.tool.execute({ target: 'private:1#qq/adapter-onebot', text: '晚上好', voice: true }))
      .ok,
    false,
  )
  assert.equal(s.calls.length, 0)
  const group = setup(t, { kind: 'group', level: 'social' })
  assert.equal(group.tool, undefined)
  assert.equal(group.calls.length, 0)
})

test('原有私聊戳一戳仍报告实际成功，不误判成没发', async (t) => {
  const s = setup(t, { patch: { inboundAccess: access(['9'], ['2']) } })
  const r = await s.tool.execute({
    target: 'private:2#qq/adapter-onebot',
    text: '<message><onebot:poke/></message>',
  })
  assert.equal(r.ok, true)
  assert.deepEqual(r.sentTypes, ['onebot:poke'])
  assert.equal(s.calls[0].action, 'send_poke')
})

test('同一条旧格式消息语音和文字混排，回执保留两种实际类型', async (t) => {
  const s = setup(t)
  const r = await send(s, { text: '<voice>晚上好</voice>|||这条是文字说明' })
  assert.equal(r.ok, true)
  assert.deepEqual(new Set(r.sentTypes), new Set(['voice', 'text']))
})

test('模块包装层保留第三个发送参数，普通旧调用仍能使用', async () => {
  const calls = []
  const core = {
    hub: {
      subagentFor() {},
      deliver: (...args) => {
        calls.push(args)
        return { sent: 'ok' }
      },
    },
  }
  const scoped = scopeCoreForModule(core, 'test-module')
  await scoped.hub.deliver('group:9#qq/adapter-onebot', '你好', { voice: true, own: true })
  assert.deepEqual(calls[0], [
    'group:9#qq/adapter-onebot',
    '你好',
    { voice: true, own: true, sourceModule: 'test-module' },
  ])
  await scoped.hub.deliver('group:9#qq/adapter-onebot', '普通消息')
  assert.deepEqual(calls[1], [
    'group:9#qq/adapter-onebot',
    '普通消息',
    { sourceModule: 'test-module' },
  ])
  const policy = { reserve() {} }
  await scoped.hub.deliver('group:9#qq/adapter-onebot', '引擎消息', { enginePolicy: policy })
  assert.equal(calls[2][2].enginePolicy, policy)
})

test('显式语音仍清理模型残片和Markdown，沉默不合成', async (t) => {
  const s = setup(t)
  const r = await send(s, { voice: true, text: 'm00896b **晚上好**' })
  assert.equal(r.ok, true)
  assert.equal(s.spoken[0], '晚上好')
  const empty = await send(s, { voice: true, text: '[沉默]' })
  assert.equal(empty.ok, false)
  assert.equal(s.calls.length, 1)
})

test('两个目标并发投递的回执不串台', async (t) => {
  const s = setup(t, { patch: { inboundAccess: access(['9'], ['2']) } })
  const [voice, text] = await Promise.all([
    send(s, { text: '晚上好', voice: true }),
    s.tool.execute({ target: 'private:2#qq/adapter-onebot', text: '文字说明' }),
  ])
  assert.deepEqual(voice.sentTypes, ['voice'])
  assert.deepEqual(text.sentTypes, ['text'])
})

test('跨聊天发送抛异常也不透传路径或代码，不自动重发', async () => {
  let calls = 0
  const hub = {
    deliver: async () => {
      calls++
      throw Error('ENOENT /home/private/voice.js at send()')
    },
  }
  const tool = chatToolsFor({
    config: normalize({ owners: [{ platform: 'qq', userId: '1' }], inboundAccess: access(['9']) }),
    hub,
    logger: { warn() {} },
  }).find((t) => t.name === 'aura-tool-send_message')
  const r = await tool.execute({ target: 'group:9#qq/adapter-onebot', text: '你好', voice: true })
  assert.equal(r.ok, false)
  assert.match(r.message, /发送结果未确认/)
  assert.doesNotMatch(r.message, /private|ENOENT|voice\.js|send\(\)/)
  assert.equal(calls, 1)
})

test('跨群两条语音：多写一个分隔竖线不会夹带 | 消息，回执只报告语音', async (t) => {
  const s = setup(t)
  const r = await send(s, { text: '<voice>第一条语音</voice>||||<voice>第二条语音</voice>' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.sentTypes, ['voice'])
  assert.deepEqual(types(s), ['record', 'record'])
  assert.deepEqual(s.spoken, ['第一条语音', '第二条语音'])
})

test('消息和文件只投递到当前账号白名单中的完整目标', async () => {
  const sent = []
  const cfg = normalize({
    owners: [{ platform: 'qq', userId: '1' }],
    inboundAccess: access(['team', 'team:design']),
    files: { enabled: true },
  })
  const hub = {
    deliver: async (room) => {
      sent.push(room)
      return { sentTypes: ['text'] }
    },
    sendFile: async (room) => {
      sent.push(room)
      return true
    },
  }
  const tools = chatToolsFor({ config: cfg, hub })
  for (const [name, payload] of [
    ['aura-tool-send_message', { text: '问好' }],
    ['aura-tool-send_file', { file: 'notes.txt' }],
  ]) {
    const tool = tools.find((t) => t.name === name)
    for (const target of ['group:team:design', 'group:team%3Adesign#qq/adapter-onebot']) {
      assert.equal((await tool.execute({ ...payload, target })).ok, true)
      assert.equal(sent.pop(), 'group:team%3Adesign#qq/adapter-onebot')
    }
    for (const target of [
      'group:team:unknown',
      'group:team#qq/other',
      'group:team#other/adapter-onebot',
    ]) {
      assert.equal((await tool.execute({ ...payload, target })).ok, false)
      assert.deepEqual(sent, [])
    }
  }
})
