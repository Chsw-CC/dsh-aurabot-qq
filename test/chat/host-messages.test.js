import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { createTurnEvents } from '../../packages/modules/chat/turn/events.ts'
import { currentInput, stageInput } from '../../packages/modules/chat/turn/principals.ts'

function fixture() {
  const state = {
    senders: new Set(['10001']), authoritySenders: ['10001'], speakers: ['10001'],
    lastText: '原始消息', prevText: '前一条', messageId: 'mid', taskSourceId: 'request',
    toolRound: Symbol(), turnToken: {}, directOwner: false,
  }
  const refreshed = []
  const { onSessionEvent } = createTurnEvents({
    isDisposed: () => false, getConfig: () => normalize({}),
    sessionToChat: new Map([['s', 'private:10001#qq/adapter-onebot']]),
    store: { sessionPersona: new Map(), pnow: () => '' },
    turnState: new Map([['s', state]]), turnGuard: {},
    refreshQueuedTools: () => refreshed.push(state.toolRound),
  })
  const emit = (kind, id, nested = false) => {
    const message = { source: { kind }, id, content: [{ type: 'text', text: '宿主附加文本' }] }
    onSessionEvent({ id: 's' }, { type: 'user/message', data: nested ? { message } : message })
  }
  const stage = () => stageInput(state, 'local', '10001',
    { authoritySenders: ['10001'], taskSourceId: 'request' }, 'mid')
  return { state, emit, refreshed, stage }
}

test('宿主上下文不会改写正文或重挂工具，审批通知不能授予主人权限', () => {
  for (const accepted of [undefined, new Set(), new Set(['10001'])]) {
    const { state, emit, refreshed } = fixture()
    state.accepted = accepted
    const snapshot = { ...state }
    for (const kind of ['runtime-context', 'time-context', 'user-approval', 'ptc-mode', 'chess-context',
      'agent-instructions', 'compact-basic', 'compact-checkpoint', 'plan-mode', 'model-selection',
      'repeat-tool-reminder', 'skill-catalog', 'tmux-context']) emit(kind, 'local', true)
    assert.deepEqual(state, snapshot)
    assert.deepEqual(refreshed, [])
    assert.equal(currentInput(state), Boolean(accepted?.size))
  }
})

test('平台回显前收到通知保留工具快照，只有回显匹配才接纳发言人', () => {
  const { state, emit, refreshed, stage } = fixture()
  stage()
  const round = state.toolRound
  emit('user-approval', 'local')
  emit('host-notice-before-echo')
  emit('aurabot', 'other')
  assert.equal(state.toolRound, round)
  assert.equal(currentInput(state), false)
  assert.equal(state.lastText, '原始消息')
  assert.equal(state.stagedInputs.size, 1)
  assert.deepEqual(refreshed, [])
  emit('aurabot', 'local', true)
  emit('runtime-context')
  assert.equal(currentInput(state), true)
  assert.deepEqual([...state.accepted], ['10001'])
  assert.equal(state.taskSourceId, 'request')
  assert.deepEqual(refreshed, [round])
})

test('后台任务即使穿插在回显前后，也不能借用平台或桌面权限', () => {
  for (const kind of ['timer', 'job', 'cron', 'automation']) {
    for (const admitted of [false, true]) {
      const { state, emit, refreshed, stage } = fixture()
      stage()
      if (admitted) emit('aurabot', 'local')
      state.directOwner = true
      emit(kind)
      assert.equal(currentInput(state), false)
      assert.equal(state.toolRound, undefined)
      assert.equal(state.taskSourceId, undefined)
      assert.equal(state.senders.size, 0)
      assert.equal(state.authoritySenders, undefined)
      assert.equal(state.messageId, '')
      assert.equal(refreshed.at(-1), undefined)
    }
  }
})
