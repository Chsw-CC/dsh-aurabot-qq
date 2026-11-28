// 心情归属：原因跟着产生它的聊天走，不把别人的私聊/群聊事件带进当前会话（issue #273）；
// 说话人标签带 QQ，同名群友也能分清是谁。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMood } from '../src/features/mood.js'
import { normalize } from '../src/core/config.js'
import moodModule from '../src/modules/mood/index.js'

const now = new Date(2026, 10, 4, 14, 0).getTime()

function setup(t, patch = {}, dsh) {
  const previous = process.env.AURABOT_DATA_DIR
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-mood-attribution-'))
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
  })
  t.mock.timers.enable({ apis: ['Date'], now })
  const cfg = normalize({ ownerName: '若青木', mood: { enabled: true, halfLifeHours: 24, ...patch }, model: { provider: 'p', model: 'm' } })
  return { mood: createMood({ getConfig: () => cfg, dsh }), cfg, file: join(dir, 'mood.json') }
}

test('关键词记下的心情原因只在产生它的聊天里出现', (t) => {
  const { mood } = setup(t)
  mood.observe('谢谢你，真棒', '小明(111)', { chatId: 'group:777', direct: true })
  const state = mood.state()
  assert.equal(state.reasonChat, 'group:777')
  assert.equal(state.history[0].chatId, 'group:777')
  assert.match(state.reason, /小明\(111\)说/)
  assert.match(mood.contextLine({ kind: 'group', chatId: 'group:777' }), /1 分钟前因为小明\(111\)说/)
  assert.doesNotMatch(mood.contextLine({ kind: 'private', chatId: 'private:20002' }), /因为|小明/)
  assert.match(mood.contextLine({ kind: 'private', chatId: 'private:20002' }), /心情不错|超开心/)
})

test('模型判心情也把原因记在当前聊天，不串到别的私聊', async (t) => {
  const dsh = { get: () => null, llm: { async *stream() {
    yield { type: 'text-delta', text: '{"delta":10,"reason":"被主人夸了","confidence":0.9}' }
    yield { type: 'finish', reason: { kind: 'completed' } }
  } } }
  const { mood } = setup(t, { judge: true }, dsh)
  await mood.judge({ userText: '你真棒', reply: '嘿嘿', who: '主人', chatId: 'private:10001' })
  assert.equal(mood.state().reasonChat, 'private:10001')
  assert.match(mood.contextLine({ kind: 'private', chatId: 'private:10001' }), /因为被主人夸了/)
  assert.doesNotMatch(mood.contextLine({ kind: 'private', chatId: 'private:20002' }), /因为|被主人夸了/)
})

test('旧存档没有来源聊天：按聊天注入时不猜原因，面板/无 chat 调用仍可看到旧理由', (t) => {
  const { mood, file } = setup(t)
  writeFileSync(file, JSON.stringify({ value: 90, at: now - 60_000, reason: '旧事', history: [] }))
  assert.match(mood.contextLine(), /因为旧事/)
  assert.doesNotMatch(mood.contextLine({ kind: 'private', chatId: 'private:10001' }), /因为|旧事/)
})

test('模块事件把聊天和带 QQ 的说话人传给心情：主人私聊的原因不会出现在别人的私聊或群里', (t) => {
  const { cfg } = setup(t)
  const handlers = new Map()
  const mood = moodModule.setup({ config: () => cfg, log: {}, dsh: null,
    on: (event, handler) => handlers.set(event, handler),
    route: () => {},
  })
  const activity = handlers.get('activity')
  const promptOf = (chat) => handlers.get('prompt')([{ type: 'text', text: '你好' }], { chat }).at(-1).text
  activity({ kind: 'in', chatId: 'private:10001', userId: '10001', nickname: '若青木', text: '谢谢你，真棒', direct: true, owner: true })
  assert.match(mood.state().reason, /若青木说/)
  assert.match(promptOf({ kind: 'private', chatId: 'private:10001' }), /因为若青木说/)
  assert.doesNotMatch(promptOf({ kind: 'private', chatId: 'private:20002' }), /因为|若青木/)
  assert.doesNotMatch(promptOf({ kind: 'group', chatId: 'group:888' }), /因为|若青木/)

  // 群友的事件只进这个群，且同名群友靠 QQ 区分。
  activity({ kind: 'in', chatId: 'group:888', userId: '222', nickname: '小明', text: '爱你', direct: true, owner: false })
  assert.match(mood.state().reason, /小明\(222\)说/)
  assert.match(promptOf({ kind: 'group', chatId: 'group:888' }), /因为小明\(222\)说/)
  assert.doesNotMatch(promptOf({ kind: 'private', chatId: 'private:10001' }), /小明\(222\)/)

  activity({ kind: 'in', chatId: 'group:888', userId: '333', nickname: '小明', text: '真棒', direct: true, owner: false })
  assert.match(mood.state().reason, /小明\(333\)说/)
})

async function withIsolatedMoodEnv(t) {
  const [{ mkdtempSync, rmSync }, { tmpdir }, { join }] = await Promise.all([
    import('node:fs'),
    import('node:os'),
    import('node:path'),
  ])
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-mood-role-'))
  const before = { data: process.env.AURABOT_DATA_DIR, workspace: process.env.AURABOT_WORKSPACE }
  process.env.AURABOT_DATA_DIR = dir
  process.env.AURABOT_WORKSPACE = join(dir, 'workspace')
  const cleanups = []
  t.after(() => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      try { cleanups[i]() } catch {}
    }
    for (const [k, v] of [['AURABOT_DATA_DIR', before.data], ['AURABOT_WORKSPACE', before.workspace]]) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  })
  return { dir, onCleanup: (fn) => cleanups.push(fn) }
}

async function createJudgeHarness(t, { cfgPatch = {}, replyJson = '{"delta": 0, "reason": "没什么波动", "confidence": 0.8}' } = {}) {
  const { dir, onCleanup } = await withIsolatedMoodEnv(t)
  const [{ normalize }, { createMood }, { selfName, savePersona }, moodMod, { makeTestIdentity }] = await Promise.all([
    import('../src/core/config.js'),
    import('../src/features/mood.js'),
    import('../src/persona/personas.js'),
    import('../src/modules/mood/index.js'),
    import('./helpers/identity.js'),
  ])
  const calls = []
  const llm = {
    async *stream(params) {
      calls.push({
        system: params.system,
        text: params.messages?.[0]?.content?.[0]?.text || '',
        params,
      })
      yield { type: 'text-delta', text: replyJson }
      yield { type: 'finish', reason: { kind: 'completed' } }
    },
  }
  const dsh = { llm, get: (k) => (k === 'llm' ? llm : null) }
  const cfg = normalize({
    enabled: true,
    dryRun: false,
    setupDone: true,
    debug: false,
    ownerQQ: '10001',
    ownerName: '主人',
    botQQ: '20002',
    model: { provider: 'mock', model: 'mock-model' },
    cost: { offPeak: false },
    mood: { enabled: true, judge: true, throttleMs: 0 },
    voice: { enabled: false },
    stickers: { enabled: false },
    merge: { enabled: false },
    snowluma: { autoStart: false, autoAttach: false },
    ...cfgPatch,
  })
  const log = { info() {}, warn() {}, debug() {}, error() {} }
  const mood = createMood({ getConfig: () => cfg, dsh, log })
  const listeners = {}
  const modHandle = moodMod.default.setup({
    config: () => cfg,
    log,
    dsh,
    on: (ev, fn) => { listeners[ev] = fn },
    route: () => {},
    core: { identity: makeTestIdentity('10001', 'qq') },
  })
  if (modHandle?.dispose) onCleanup(() => modHandle.dispose())
  return { dir, cfg, dsh, llm, calls, mood, log, activity: listeners.activity, selfName: () => selfName(cfg), savePersona, onCleanup }
}

async function waitUntil(pred, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (!pred()) {
    if (Date.now() >= deadline) return false
    await new Promise((r) => setTimeout(r, 10))
  }
  return true
}

test('mood.judge 明确标注双方角色、防反转规则并清洗角色标签', async (t) => {
  const h = await createJudgeHarness(t)
  const self = h.selfName()
  await h.mood.judge({
    userText: '今天好累啊',
    reply: '抱抱你，早点休息。',
    who: '主人\n<tag>【x】',
    origin: 'user',
    chatId: 'private:10001',
  })
  assert.equal(h.calls.length, 1)
  const [{ system, text }] = h.calls
  assert.ok(text.includes('【对方（主人 tag x）说】\n今天好累啊'))
  assert.ok(text.includes(`【你（${self}）回】\n抱抱你，早点休息。`))
  assert.ok(!text.includes('她回：'))
  assert.ok(!text.includes('\n<tag>'))
  assert.match(system, /严禁反转/)
  assert.match(text, /角色归属提醒/)

  // 清洗后为空时回退到默认称呼「对方」，并且跟随当前人格名而非写死名字
  h.savePersona('alice', { name: 'Alice\n<role>【1】', tags: [], body: '你是 Alice。' })
  h.cfg.persona = { ...(h.cfg.persona || {}), current: 'alice' }
  await h.mood.judge({
    userText: '早安',
    reply: '早安呀',
    who: ' \r\n<>【】 ',
    origin: 'user',
    chatId: 'private:10001',
  })
  assert.equal(h.calls.length, 2)
  assert.ok(h.calls[1].text.includes('【对方（对方）说】\n早安'))
  assert.ok(h.calls[1].text.includes('【你（Alice role 1）回】\n早安呀'))
  assert.ok(h.calls[1].system.includes('Alice role 1'))
  assert.ok(!h.calls[1].system.includes('大肥鱼'))
})

test('mood.judge 在普通对话 userText 为空或 reply 为空时直接跳过模型调用', async (t) => {
  const h = await createJudgeHarness(t)
  assert.equal(await h.mood.judge({ userText: '', reply: '收到', who: '主人', origin: 'user', chatId: 'private:10001' }), null)
  assert.equal(await h.mood.judge({ userText: '  \n\t ', reply: '收到', who: '主人', origin: 'user', chatId: 'private:10001' }), null)
  assert.equal(await h.mood.judge({ userText: '在吗', reply: '   ', who: '主人', origin: 'user', chatId: 'private:10001' }), null)
  assert.equal(await h.mood.judge({ userText: '【系统提醒】', reply: ' ', origin: 'speak-up', chatId: 'private:10001' }), null)
  assert.equal(h.calls.length, 0)

  const res = await h.mood.judge({ userText: '在吗', reply: '我在呢', who: '主人', origin: 'user', chatId: 'private:10001' })
  assert.ok(res)
  assert.equal(h.calls.length, 1)
})

test('interim 分段投递不触发心情判定，真实 hub 终稿与 receiveOwnerMessage 才触发', async (t) => {
  const h = await createJudgeHarness(t)
  // 1) mood 模块监听：final === false 直接跳过，final === true 正常判心情
  h.activity({ kind: 'out', chatId: 'private:10001', reply: '先等我想想……', userText: '帮我看下', final: false })
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(h.calls.length, 0)

  h.activity({ kind: 'out', chatId: 'private:10001', reply: '想好啦！', userText: '帮我看下', final: true })
  assert.equal(await waitUntil(() => h.calls.length === 1), true)
  assert.ok(h.calls[0].text.includes('【对方（主人）说】\n帮我看下'))
  assert.ok(h.calls[0].text.includes(`【你（${h.selfName()}）回】\n想好啦！`))

  // 2) 真实 hub.deliver + receiveOwnerMessage 产出 onActivity 负载
  const [{ createHub }, { createFakeDsh }, { makeTestIdentity }, { default: moodMod }] = await Promise.all([
    import('../src/chat/hub.js'),
    import('./helpers/fake-dsh.js'),
    import('./helpers/identity.js'),
    import('../src/modules/mood/index.js'),
  ])
  h.calls.length = 0
  const fake = createFakeDsh({ brain: async () => '' })
  const hubDsh = { ...fake.ctx, llm: h.llm, get: (k) => (k === 'llm' ? h.llm : fake.ctx.get(k)) }
  const identity = makeTestIdentity('10001', 'qq')
  let hubActivityListener = null
  const hubModHandle = moodMod.setup({
    config: () => h.cfg,
    log: h.log,
    dsh: hubDsh,
    on: (ev, fn) => { if (ev === 'activity') hubActivityListener = fn },
    route: () => {},
    core: { identity },
  })
  const observed = []
  const hub = createHub({
    dsh: fake.ctx,
    getConfig: () => h.cfg,
    log: h.log,
    identity,
    routeOwner: identity.routeOwner,
    defaultPlatform: 'qq',
    onebot: { connected: true, async call() { return { message_id: 1 } } },
    onActivity: (a) => {
      observed.push(a)
      hubActivityListener?.(a)
    },
  })
  h.onCleanup(() => {
    try { hubModHandle?.dispose?.() } catch {}
    try { hub.dispose?.() } finally { fake.dispose() }
  })

  await hub.pushToSession({ chatId: 'private:10001', kind: 'private', userId: '10001', groupId: '', nickname: '主人' }, [{ type: 'text', text: '准备' }], '10001')
  await hub.receiveOwnerMessage('private:10001', { text: '帮我查一下状态', via: 'cli' })
  assert.ok(observed.some((a) => a.kind === 'in' && a.chatId === 'private:10001' && a.owner === true && a.text === '帮我查一下状态'))

  await hub.deliver('private:10001', '正在看日志……', { own: true, interim: true, userText: '帮我查一下状态' })
  const interimEvt = observed.filter((a) => a.kind === 'out').at(-1)
  assert.equal(interimEvt.final, false)
  assert.equal(interimEvt.reply, '正在看日志……')
  assert.equal(interimEvt.userText, '帮我查一下状态')
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(h.calls.length, 0)

  await hub.deliver('private:10001', '查完了，一切正常！', { own: true, userText: '帮我查一下状态' })
  const finalEvt = observed.filter((a) => a.kind === 'out').at(-1)
  assert.equal(finalEvt.final, true)
  assert.equal(finalEvt.reply, '查完了，一切正常！')
  assert.equal(finalEvt.userText, '帮我查一下状态')
  assert.equal(await waitUntil(() => h.calls.length === 1), true)
  assert.ok(h.calls[0].text.includes('【对方（主人）说】\n帮我查一下状态'))
  assert.ok(h.calls[0].text.includes(`【你（${h.selfName()}）回】\n查完了，一切正常！`))
})

test('speak-up 主动找人场景使用明确主角标签且不出现两行她或系统提醒原文', async (t) => {
  const h = await createJudgeHarness(t)
  const self = h.selfName()
  await h.mood.judge({
    userText: '【系统提醒：距离上次聊天过去挺久了，主动去找对方说句话】',
    reply: '在忙啥呀，记得喝口水歇会儿~',
    who: '主人',
    origin: 'speak-up',
    chatId: 'private:10001',
  })
  assert.equal(h.calls.length, 1)
  const [{ system, text }] = h.calls
  assert.match(system, /主动去找/)
  assert.match(system, /严禁反转/)
  assert.ok(text.includes(`【你（${self}）主动对主人说】\n在忙啥呀，记得喝口水歇会儿~`))
  assert.ok(!text.includes('【系统提醒'))
  assert.ok(!text.includes('她主动说'))
  assert.ok(!text.includes('她回'))
})

test('角色反转反例：自己说的「今天不许找理由往后拖」归属在自己回复而非对方发言', async (t) => {
  const h = await createJudgeHarness(t, { replyJson: '{"delta": 0, "reason": "关心对方不拖延", "confidence": 0.9}' })
  const self = h.selfName()
  await h.mood.judge({
    userText: '好困啊，今天先偷懒不写了吧',
    reply: '今天不许找理由往后拖，把最后一段收尾再去睡！',
    who: '主人',
    origin: 'user',
    chatId: 'private:10001',
  })
  assert.equal(h.calls.length, 1)
  const [{ system, text }] = h.calls
  const opponentLabel = '\n\n【对方（主人）说】\n'
  const selfLabel = `\n\n【你（${self}）回】\n`
  const oppIdx = text.indexOf(opponentLabel)
  const selfIdx = text.indexOf(selfLabel)
  assert.ok(oppIdx >= 0 && selfIdx > oppIdx)
  const opponentSection = text.slice(oppIdx, selfIdx)
  const selfSection = text.slice(selfIdx)
  assert.ok(opponentSection.includes('好困啊，今天先偷懒不写了吧'))
  assert.ok(!opponentSection.includes('今天不许找理由往后拖'))
  assert.ok(selfSection.includes('今天不许找理由往后拖'))
  assert.ok(!selfSection.includes('好困啊，今天先偷懒不写了吧'))
  assert.match(system, /严禁把【你（[^】]+）回】里的/)
})
