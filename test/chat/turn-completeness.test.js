import test from 'node:test'
import assert from 'node:assert/strict'
import { createTurnQueue } from '../../packages/modules/chat/turn/queue.ts'
import { normalize } from '../../src/core/config/index.ts'

function setup(t, classify, overrides = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const config = normalize({ merge: overrides })
  const sent = []
  const turnGuard = {
    groupChatAllowed: () => true, isBusy: () => false, clearRunning() {},
    turnSignature: () => '', pending: new Map(), RANK: {}, busyTurns: new Map(), busySessions: new Map(), busy: new Map(),
  }
  const queue = createTurnQueue({ getConfig: () => config, isDisposed: () => false,
    turnGuard, groups: {groupEngagedRun:new Map(), groupRefs:new Map(), groupMusts:new Map()},
    groupPrompt: async () => ({text:'群聊', query:'', speakers:[], archiveMessages:[]}), lastSpeaker:new Map(), classify, log: { info() {} },
    pushToSession: async (chat, content) => sent.push([chat.chatId, content[0].text]),
  })
  const say = (text, id = 'sandbox:a') => queue.enqueue({ kind: 'private', chatId: id }, [{ type: 'text', text }], 'admin', false, 'must', { userText: text })
  const tick = async ms => { await Promise.resolve(); await Promise.resolve(); t.mock.timers.tick(ms); await Promise.resolve(); await Promise.resolve() }
  return { say, tick, sent, queue }
}

test('连发三个引子先等待，补完整句后按原顺序只提交一次', async t => {
  const inputs = []
  const {say, tick, sent} = setup(t, async text => { inputs.push(text.trim()); return 0.99 })
  for (const part of ['哦对了','我想起来了','就是']) { say(part); await tick(3200); assert.equal(sent.length, 0) }
  say('活动改到周六下午三点了，你能来吗？')
  await tick(2500)
  const all = '哦对了\n我想起来了\n就是\n活动改到周六下午三点了，你能来吗？'
  assert.deepEqual(inputs, [all])
  assert.deepEqual(sent, [['sandbox:a', all]])
})

test('分类器判断未完时继续等待；并行会话的完整问句正常提交', async t => {
  const {say, tick, sent} = setup(t, async text => text.includes('回去拿') ? 0.1 : 0.99)
  say('我打算回去拿'); say('几点集合？', 'sandbox:b')
  await tick(2500)
  assert.deepEqual(sent, [['sandbox:b','几点集合？']])
  await tick(7500)
  assert.deepEqual(sent[1], ['sandbox:a', '我打算回去拿'])
})

test('迟到的分类结果不能抢在新分句前提交，停发后只提交一次', async t => {
  let resolve
  const {say, tick, sent} = setup(t, () => new Promise(r => { resolve = r }), {maxSec: 8})
  say('我今天'); await tick(200)
  say('就是'); resolve(1); await tick(0)
  await tick(9900); assert.equal(sent.length, 0)
  await tick(100); await tick(30000)
  assert.deepEqual(sent, [['sandbox:a', '我今天\n就是']])
})

test('旧配置关闭了连发合并也使用本地判断', async t => {
  let calls = 0
  const {say, tick, sent} = setup(t, async () => { calls++; return 0.1 }, {enabled:false, checkCompleteness:false})
  say('我发现'); await tick(2500)
  assert.equal(calls, 1); assert.equal(sent.length, 0)
  await tick(7500); assert.equal(sent.length, 1)
})

test('模型不可用时按基础停顿提交', async t => {
  const {say, tick, sent} = setup(t, async () => { throw Error('离线') })
  say('明天几点集合？'); await tick(2500)
  assert.equal(sent.length, 1)
})

test('分类器超时后仍提交一次', async t => {
  let resolve
  const {say, tick, sent} = setup(t, () => new Promise(r => { resolve = r }))
  say('明天几点集合？'); await tick(2500); await tick(1000)
  resolve(0); await tick(10000)
  assert.equal(sent.length, 1)
})


test('截图里的拆词持续超过旧上限，结束时八段只提交一次', async t => {
  const { say, tick, sent } = setup(t, async text => text.trim().endsWith('我发现') ? 0.1758 : 0.975)
  const parts = ['哦对了', '我发现', '就是', '鸣潮', '好像', '要', '更新', '了']
  for (const part of parts.slice(0, -1)) {
    say(part)
    await tick(3150)
    assert.equal(sent.length, 0, part)
  }
  say('了')
  await tick(2500)
  assert.deepEqual(sent, [['sandbox:a', parts.join('\n')]])
})

test('整句高分但最新短片段不完整时等，单独的完整短答案按基础停顿回', async t => {
  const { say, tick, sent } = setup(t, async text => text === '好像' ? 0.26 : 0.97)
  say('刚才我看了那个视频')
  say('好像')
  say('收到', 'sandbox:b')
  await tick(2500)
  assert.deepEqual(sent, [['sandbox:b', '收到']])
  await tick(7500)
  assert.equal(sent.length, 2)
})

test('连续短片段在模型超时的情况下也能等到真正停顿', async t => {
  const { say, tick, sent } = setup(t, () => new Promise(() => {}))
  for (const part of ['说起', '那次', '旅行']) say(part)
  await tick(2500)
  await tick(1000)
  assert.equal(sent.length, 0)
  await tick(6500)
  assert.deepEqual(sent, [['sandbox:a', '说起\n那次\n旅行']])
})

test('同群两人交错讲话，完整度只用各自的文本，最后合并为一个群轮次', async t => {
  const inputs = []
  const {queue, tick, sent} = setup(t, async text => { inputs.push(text); return text === '我发现' ? 0.1 : 0.99 })
  const say = (id, text) => queue.enqueue({kind:'group', chatId:'group:1'}, [], id, false, 'engaged', {userText:text})
  say('a', '我发现'); say('b', '你打游戏吗？')
  await tick(500)
  assert.equal(sent.length, 0)
  say('a', '活动改到下午三点了。')
  await tick(500)
  assert.deepEqual(inputs, ['我发现','你打游戏吗？','我发现\n活动改到下午三点了。'])
  assert.deepEqual(sent, [['group:1','群聊']])
})
