import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addPendingPurpose,
  buildPurposePrompt,
  collectMaterials,
  createPurposeState,
  formGoalHypotheses,
  goalToCandidate,
  minePurposeSeeds,
  normalizePurposeState,
} from '../../../packages/modules/purpose/impl/engine/index.ts'
import { followUpStatus } from '../../../packages/modules/purpose/impl/module/follow-up.ts'
import { openOwnerChannel } from '../../../packages/modules/purpose/owners.ts'
import { createReminders } from '../../../packages/modules/purpose/impl/module/reminders.ts'
import { normalize } from '../../../src/core/config/index.ts'

const now = new Date(2026, 11, 2, 16).getTime()
const morning = now - 6 * 3600_000
const privateLine = (text) => ({
  id: 'original',
  source: 'qq',
  kind: 'owner',
  who: '主人',
  text,
  at: morning,
  meta: { type: 'private' },
})

test('普通告别只留下原话，旧版已经存下的告别目标也不再选中', () => {
  for (const text of ['我要去上课啦', '我先去开会了！', '要去上班了']) {
    const materials = [privateLine(text)]
    assert.deepEqual(minePurposeSeeds({ materials, now }), [])
    const oldGoal = {
      owner: 'owner',
      domain: 'care',
      intent: '想知道后来怎么样',
      evidence: [{ id: 'original', text, at: morning }],
      lastSeenAt: now,
    }
    assert.deepEqual(formGoalHypotheses({ materials, now, goals: [oldGoal] }).goals, [])
  }
})

test('有具体担忧的去向仍可跟进，重新扫描和读盘都保留原话时间', () => {
  const text = '我要去上课啦，今天第一次做课程演讲，有点紧张'
  const materials = [privateLine(text)]
  const repeated = collectMaterials({
    now,
    ownerKey: 'private:owner',
    conversations: [
      {
        key: 'private:owner',
        type: 'private',
        recentMessages: [morning - 60_000, morning].map((time) => ({ text, time, isOwner: true })),
      },
    ],
  })
  assert.equal(repeated.items[0].at, morning)
  const first = formGoalHypotheses({ materials, now })
  const saved = JSON.parse(JSON.stringify(first))
  const second = formGoalHypotheses({ ...saved, materials, now: now + 3600_000 })
  const goal = second.goals.find((row) => row.owner === 'owner')
  assert.equal(goal.lastSeenAt, morning)
  const selected = goalToCandidate({ ...goal, lastSeenAt: now })
  assert.equal(selected.evidence, text)
  assert.equal(selected.at, morning)
  const prompt = buildPurposePrompt({ selected, now })
  assert.ok(prompt.includes('6 小时前的依据：' + text))
  assert.ok(prompt.includes('已经说过结果'))
  const state = createPurposeState(now)
  addPendingPurpose(state, {
    text: '想听听第一次演讲的感受',
    at: selected.at,
    evidence: selected.evidence,
    now,
  })
  const pending = normalizePurposeState(JSON.parse(JSON.stringify(state)), now).pending[0]
  assert.equal(pending.evidence, text)
  assert.equal(pending.at, morning)
  const due = collectMaterials({
    now,
    followUpRecords: [
      {
        id: 'fact',
        saidAt: morning,
        text,
        followUp: { at: now - 1000, tries: 0, question: '演讲感觉如何？' },
      },
    ],
  }).items[0]
  assert.equal(due.at, morning)
})

test('到点复看时读入后文；已结束可以沉默，新消息能拦住在途草稿，明确预约照常送达', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'purpose-follow-up-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const target = { platform: 'sandbox', botId: 'school-bot', type: 'private', id: 'parent' }
  const cfg = normalize({
    enabled: true,
    owners: [{ ...target, userId: target.id }],
    ext: { purpose: { enabled: true } },
    speakUp: { enabled: true, reminderEnabled: true },
  })
  const rows = [],
    sent = [],
    calls = []
  const say = (text, at) => rows.push({ role: 'user', speaker: '主人', text, at })
  const timeline = {
    enabled: () => true,
    read: () => ({ messages: rows.slice(), revision: rows.length, busy: false }),
    record: (_target, _self, _persona, line) => rows.push(line),
  }
  const bot = {
    platform: target.platform,
    id: target.botId,
    selfId: 'school',
    status: 'online',
    sendPrivateMessage: async (_id, el) => {
      sent.push(el.attrs.content)
      return { id: String(sent.length) }
    },
  }
  let answer = '[沉默]',
    during
  const ctx = {
    root: { config: cfg },
    chat: { muted: () => false },
    bots: { list: () => [bot], get: () => bot },
    get: (key) => (key === 'room-timeline' ? timeline : undefined),
    require: () => timeline,
    llm: {
      generate: async (request) => {
        calls.push(JSON.parse(request.text))
        during?.()
        return answer
      },
    },
  }
  const channel = openOwnerChannel(ctx, target, bot, () => true)
  assert.equal(channel.available(), true)
  const setup = () =>
    createReminders({
      getConfig: () => cfg,
      channel,
      hub: {},
      clean: (text) => (text === '[沉默]' ? '' : text),
      log: { info() {}, warn() {} },
      purposeDir: (file) => join(dir, file),
    })
  t.mock.method(Date, 'now', () => morning)
  let reminders = setup()
  say('我今天第一次讲公开课，有点紧张', morning)
  const add = (time, note, type) =>
    assert.equal(reminders.addReminder('2026-12-02 ' + time, note, type).ok, true)
  add('15:59', '公开课的感受', 'wake')
  add('16:00', '晚上的排练', 'wake')
  add('16:01', '备课近况', 'wake')
  add('16:02', '带上教案', 'fixed')
  reminders = setup()
  say('下课了，公开课很顺利！今天先不说这个了。', now - 3600_000)
  Date.now.mock.mockImplementation(() => now)
  await reminders.tickReminders(now)
  assert.equal(calls.length, 0)
  await reminders.tickReminders(now)
  assert.deepEqual(sent, [])
  assert.equal(calls.length, 1)
  assert.match(calls[0].instruction, /已有结果/)
  assert.deepEqual(
    calls[0].history.map((row) => [row.text, Date.parse(row.time)]),
    [
      ['我今天第一次讲公开课，有点紧张', morning],
      ['下课了，公开课很顺利！今天先不说这个了。', now - 3600_000],
    ],
  )
  assert.equal(reminders.reminderList().length, 2)
  Date.now.mock.mockImplementation(() => now + 60_000)
  during = () => say('教案也准备好了', Date.now())
  answer = '<message>备课感觉怎么样？</message>'
  await reminders.tickReminders(Date.now())
  assert.deepEqual(sent, [])
  assert.equal(calls.length, 2)
  during = undefined
  Date.now.mock.mockImplementation(() => now + 120_000)
  await reminders.tickReminders(Date.now())
  assert.deepEqual(sent, ['提醒你：带上教案'])
  assert.equal(calls.length, 2)
})

test('课上发生的事已有结论且明确结束话题，只拦截相关自主跟进', () => {
  const lines = [
    { role: 'user', at: morning, text: '第一次试讲，有点紧张。' },
    { role: 'user', at: now - 1, text: '试讲很顺利，老师夸了我的例子。今天先不说这个了。' },
  ]
  assert.equal(followUpStatus(lines, '想知道试讲的感受', morning, now), 'declined')
  assert.equal(followUpStatus(lines, '明天排练要带什么乐器', morning, now), undefined)
  assert.equal(followUpStatus(lines, '想知道试讲的感受', morning, now + 86400_000), undefined)
  lines.push({ role: 'user', at: now, text: '我又想起试讲时的一件事，我们聊聊吧' })
  assert.equal(followUpStatus(lines, '想知道试讲的感受', morning, now), undefined)
})

test('同一件事已有明确结果就收尾，不把假设、否定或未解的担忧当作结果', () => {
  const topic = '第一次试讲，有点紧张。'
  const status = (text) => followUpStatus([{ role: 'user', at: now, text }], topic, morning, now)
  assert.equal(status('试讲很顺利，老师夸了我的例子。'), 'answered')
  for (const text of ['如果试讲很顺利就好了。', '试讲不太顺利，我还在担心。', '排练很顺利。']) {
    assert.equal(status(text), undefined)
  }
})
