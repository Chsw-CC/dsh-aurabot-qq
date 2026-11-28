import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSessionReset } from '../../packages/modules/chat/session/reset.ts'
import { createSessionStore } from '../../packages/modules/chat/store/sessions.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('重新开始一个账号的会话，保留同平台另一账号和其他平台的同名群', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-account-sessions-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  const getConfig = () => ({ persona: { current: 'first', dataOwner: 'first' } })
  const store = createSessionStore({ getConfig })
  const target = 'group:room#sandbox/bot'
  const keep = { 'group:room#sandbox/other': { sessionId: 'other' }, 'group:room#second/bot': { sessionId: 'second' } }
  for (const id of ['first', 'another']) {
    store.saveMap({ chats: { ...keep, [target]: { sessionId: id, sessions: { otherPreset: 'alternate' } } } }, id)
  }
  const archived = []
  const pending = new Map([[target, {}]])
  const noop = () => {}
  const reset = createSessionReset({
    dsh: { workspaceRegistry: { archiveSession: sid => archived.push(sid) } }, getConfig,
    log: { info: noop }, store, sessionToChat: new Map(), turnState: new Map(),
    bindings: { mounted: new Map(), clearSlowNotices: noop }, clearSeed: noop, stopTyping: noop,
    outputSources: new Map(), turnGuard: { isBusy: () => false, running: new Set(), pending },
    sendChain: new Map(), isCreating: () => false,
  })
  const account = { platform: 'sandbox', botId: 'bot' }
  assert.equal((await reset.resetSessions(account)).ok, false)
  for (const id of ['first', 'another']) assert.ok(store.map(id).chats[target])
  pending.clear()
  assert.equal((await reset.resetSessions(account)).ok, true)
  assert.deepEqual(archived.sort(), ['alternate', 'another', 'first'])
  for (const id of ['first', 'another']) assert.deepEqual(store.map(id).chats, keep)
})
