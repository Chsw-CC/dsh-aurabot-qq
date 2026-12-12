import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseInterruptibleTag,
  stripInterruptibleTags,
} from '../../src/chat/reply/format/interruptible-tag.ts'
import { parseReply } from '../../src/chat/reply/format/parse.ts'
import { createTurnQueue } from '../../packages/modules/chat/turn/queue.ts'

test('parseInterruptibleTag and stripInterruptibleTags handle XML formats and ignore code blocks', () => {
  assert.equal(parseInterruptibleTag('<message>你好</message>'), null)
  assert.equal(parseInterruptibleTag('<interruptible value="false"/>'), false)
  assert.equal(parseInterruptibleTag('<interruptible>false</interruptible>'), false)
  assert.equal(parseInterruptibleTag('<interruptible value="true"/>'), true)
  assert.equal(parseInterruptibleTag('```xml\n<interruptible value="false"/>\n```'), null)

  const stripped = stripInterruptibleTags(
    '<message>开始整理文件</message>\n<interruptible value="false"/>',
  )
  assert.equal(stripped.trim(), '<message>开始整理文件</message>')

  const parsed = parseReply('<message>马上处理</message><interruptible value="false"/>', {
    modelReply: true,
  })
  assert.equal(parsed.silent, false)
  assert.equal(parsed.items.length, 1)
  assert.equal(parsed.items[0].value, '马上处理')
})

test('createTurnQueue interrupts busy turn by default and preserves non-interruptible turns', () => {
  const cancelled = []
  const busy = new Map([['private:100', Date.now()]])
  const busySessions = new Map([['private:100', 'sess-1']])
  const running = new Map([['private:100', 'sess-1']])
  const token = {
    signature: 'sig',
    replySenders: new Set(['100']),
    superseded: false,
    interruptible: true,
    interrupted: false,
    delivery: new AbortController(),
  }
  const busyTurns = new Map([['private:100', token]])
  const pending = new Map()
  const queue = createTurnQueue({
    getConfig: () => ({ chat: { maxInputWaitSec: 20 }, media: {}, owners: [] }),
    log: { info() {}, debug() {}, warn() {}, error() {} },
    isDisposed: () => false,
    turnGuard: {
      groupChatAllowed: () => true,
      pending,
      RANK: { engaged: 1, interject: 2, must: 3 },
      isBusy: (id) => busy.has(id),
      running,
      busyTurns,
      turnSignature: () => 'sig',
      busySessions,
      clearRunning: (id) => running.delete(id),
      busy,
    },
    groups: {
      groupRefs: new Map(),
      groupEngagedRun: new Map(),
      groupInterjects: new Map(),
      groupMusts: new Map(),
    },
    stats: { bump() {} },
    classify: async () => 1,
    groupPrompt: async () => ({ text: '', speakers: [], archiveMessages: [] }),
    lastSpeaker: new Map(),
    pushToSession: async () => {},
    cancelActiveTurn: (chatId) => cancelled.push(chatId),
  })

  queue.enqueue(
    { chatId: 'private:100', kind: 'private', userId: '100' },
    [{ type: 'text', text: '算了别改了' }],
    '100',
    false,
    'must',
    { userText: '算了别改了' },
  )
  assert.deepEqual(cancelled, ['private:100'])
  assert.equal(token.superseded, true)
  assert.equal(token.interrupted, true)
  assert.equal(token.delivery.signal.aborted, true)
  clearTimeout(pending.get('private:100')?.timer)
  pending.clear()

  const lockedToken = {
    signature: 'sig',
    replySenders: new Set(['100']),
    superseded: false,
    interruptible: false,
    interrupted: false,
    delivery: new AbortController(),
  }
  busy.set('private:100', Date.now())
  busyTurns.set('private:100', lockedToken)
  queue.enqueue(
    { chatId: 'private:100', kind: 'private', userId: '100' },
    [{ type: 'text', text: '你在干嘛' }],
    '100',
    false,
    'must',
    { userText: '你在干嘛' },
  )
  assert.equal(cancelled.length, 1)
  assert.equal(lockedToken.superseded, false)
  clearTimeout(pending.get('private:100')?.timer)
})
