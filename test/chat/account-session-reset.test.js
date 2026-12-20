import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dataDir } from '../../src/core/store/index.ts'
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  archiveMappedSessions,
  migrateSessionTitles,
  recordHarnessSession,
} from '../../packages/modules/chat/session/ownership.ts'
import { createSessionReset } from '../../packages/modules/chat/session/reset.ts'
import { createSessionStore } from '../../packages/modules/chat/store/sessions.ts'
import { cleanupDir } from '../helpers/cleanup.js'

function createTestStore(t) {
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
  return { store, getConfig }
}

function seedMap(store, value) {
  store.updateMap((current) => {
    Object.assign(current, value)
    return true
  })
}

function legacyMap(id, value) {
  const dir = id === 'first' ? dataDir() : dataDir('persona-data', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'sessions.json'), JSON.stringify(value))
}

function resetFor(store, getConfig, workspaceRegistry, pending = new Map()) {
  const noop = () => {}
  return createSessionReset({
    dsh: { workspaceRegistry },
    getConfig,
    log: { info: noop },
    store,
    sessionToChat: new Map(),
    turnState: new Map(),
    bindings: { mounted: new Map(), clearSlowNotices: noop },
    clearSeed: noop,
    stopTyping: noop,
    outputSources: new Map(),
    turnGuard: { isBusy: () => false, running: new Set(), pending },
    sendChain: new Map(),
    isCreating: () => false,
  })
}

test('重新开始一个账号的会话，保留同平台另一账号和其他平台的同名群', async (t) => {
  const { store, getConfig } = createTestStore(t)
  const target = 'group:room#sandbox/bot'
  const keep = {
    'group:room#sandbox/other': { sessionId: 'other' },
    'group:room#second/bot': { sessionId: 'second' },
  }
  for (const id of ['first', 'another']) {
    legacyMap(id, {
      chats: {
        ...(id === 'first' ? keep : {}),
        [target]: {
          sessionId: id,
          updatedAt: id === 'first' ? 1 : 2,
          sessions: { otherPreset: 'alternate' },
        },
      },
    })
  }
  const archived = []
  const pending = new Map([[target, {}]])
  const reset = resetFor(store, getConfig, { archiveSession: (sid) => archived.push(sid) }, pending)
  const account = { platform: 'sandbox', botId: 'bot' }
  assert.equal((await reset.resetSessions(account)).ok, false)
  assert.equal(store.map().chats[target].sessionId, 'another')
  pending.clear()
  assert.equal((await reset.resetSessions(account)).ok, true)
  assert.deepEqual(archived.sort(), ['alternate', 'another', 'first'])
  const restored = createSessionStore({ getConfig }).map().chats
  assert.deepEqual(Object.keys(restored).sort(), Object.keys(keep).sort())
  for (const [room, entry] of Object.entries(keep))
    assert.equal(restored[room].sessionId, entry.sessionId)
})

test('归档失败保留映射，重试只处理失败的会话，也保留其他机器人并发写入的数据', async (t) => {
  const { store, getConfig } = createTestStore(t)
  const account = { platform: 'sandbox', botId: 'bot', selfId: 'new-login' }
  const chat = 'private:alice#sandbox/bot'
  const background = 'system:search#sandbox/bot'
  const otherLogin = { ...account, selfId: 'old-login', sessionId: 'old', chatId: chat }
  seedMap(store, {
    chats: {
      [chat]: { account, sessionId: 'live', sessions: { live: 'live', debug: 'debug' } },
      [background]: { account, sessionId: 'background' },
    },
    bindings: { old: otherLogin, retired: { ...account, sessionId: 'retired', chatId: chat } },
  })
  const calls = []
  let fail = true
  const reset = resetFor(store, getConfig, {
    list: () => [{ sessionIds: ['session-live', 'session-debug'] }],
    async archiveSession(sid) {
      calls.push(sid)
      if (sid === 'session-debug' && fail) return { ok: false }
      if (sid === 'session-live') {
        store.updateMap((current) => {
          current.chats['private:alice#satori/other'] = { sessionId: 'another-bot' }
          return true
        })
      }
    },
  })
  assert.equal((await reset.resetSessions(account)).ok, false)
  assert.deepEqual(store.map().chats[chat].sessions, { debug: 'debug' })
  assert.ok(store.map().chats['private:alice#satori/other'])
  assert.deepEqual(calls.sort(), ['background', 'retired', 'session-debug', 'session-live'])
  calls.length = 0
  fail = false
  assert.equal((await reset.resetSessions(account)).ok, true)
  assert.deepEqual(calls, ['session-debug'])
  assert.deepEqual(store.map().bindings, { old: otherLogin })
})

test('旧标题按原房间的平台迁移，无法确认归属的后台任务单独命名', async (t) => {
  const { store, getConfig } = createTestStore(t)
  seedMap(store, {
    chats: {
      'private:Alice#satori/bot-1': { sessionId: 'satori', title: 'QQ 私聊 · Alice' },
      'private:Alice#sandbox/bot-2': { sessionId: 'sandbox', title: 'QQ 私聊 · Alice' },
      'system:legacy': { sessionId: 'background', title: 'QQ · 搜索' },
    },
  })
  const titles = {}
  const dsh = {
    get: (name) =>
      name === 'sessionController' && {
        rename: ({ sessionId, title }) => {
          titles[sessionId] = title
        },
      },
    workspaceRegistry: {
      list: () => [{ sessionIds: ['session-satori', 'session-sandbox', 'session-background'] }],
    },
  }
  await migrateSessionTitles(dsh, getConfig, console)
  assert.deepEqual(titles, {
    'session-satori': 'satori 私聊 · Alice',
    'session-sandbox': 'sandbox 私聊 · Alice',
    'session-background': '后台 · 搜索',
  })
})

test('全局重置前归档各人格登记的 Harness 会话，并核对宿主回执', async (t) => {
  const { store } = createTestStore(t)
  recordHarnessSession('detached')
  seedMap(store, { chats: { 'system:ext-subagent-parent': { sessionId: 'background' } } })
  legacyMap('another', { chats: {}, bindings: { old: { sessionId: 'old' } } })
  const registry = {
    list: () => [{ sessionIds: ['session-background', 'session-old', 'unrelated'] }],
    archivedSessionIds: [],
    archiveSession() {},
  }
  const subagents = {
    listDescendants: async () => [
      { kind: 'child', id: 'legacy-child', mode: 'spawn' },
      { kind: 'child', id: 'external', mode: 'external' },
    ],
  }
  await assert.rejects(archiveMappedSessions(registry, subagents), /尚未确认/)
  registry.archiveSession = (sid) => registry.archivedSessionIds.push(sid)
  await archiveMappedSessions(registry, subagents)
  assert.deepEqual(registry.archivedSessionIds.sort(), [
    'detached',
    'legacy-child',
    'session-background',
    'session-old',
  ])
})

test('重置等待已开始的会话登记，归档期间暂停新会话，取消后恢复', async () => {
  const { openHarnessSession, pauseSessionOpening, resumeSessionOpening } =
    await import('../../packages/modules/chat/session/reset-guard.ts')
  const host = {}
  const opened = Promise.withResolvers()
  const order = []
  const create = openHarnessSession(host, async () => {
    await opened.promise
    order.push('registered')
  })
  const pause = pauseSessionOpening(host).then(() => order.push('ready to archive'))
  await assert.rejects(
    openHarnessSession(host, async () => {}),
    /正在重置/,
  )
  assert.deepEqual(order, [])
  opened.resolve()
  await Promise.all([create, pause])
  assert.deepEqual(order, ['registered', 'ready to archive'])
  resumeSessionOpening(host)
  assert.equal(await openHarnessSession(host, async () => 'ok'), 'ok')
})
