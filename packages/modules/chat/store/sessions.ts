import { existsSync, readFileSync, statSync } from 'node:fs'
import {
  isPrivateRoom,
  isSharedRoom,
  roomKey,
  scopeOfRoom,
  userOf,
} from '../../../../src/core/bot/room.ts'
import { dataDir, writeJson } from '../../../../src/core/store/index.ts'
import { dataOwner, personaDataRoots, personaNow } from '../../../../src/persona/personas.ts'
import { rememberSessions, type HarnessBinding } from '../session/ownership.ts'

export interface CreateSessionStoreOptions {
  getConfig: () => Record<string, any>
  scope?: { platform: string; botId: string }
}

interface SessionMap {
  chats: Record<string, any>
  bindings?: Record<string, HarnessBinding>
  memoryCutoffs?: Record<string, number>
  accountRooms?: boolean
}

function readMap(file: string): SessionMap {
  if (!existsSync(file)) return { chats: {} }
  // 迁移前必须完整读出旧文件，不能把解析失败当作空库覆盖。
  const state = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  if (!state?.chats || typeof state.chats !== 'object' || Array.isArray(state.chats))
    throw Error('会话映射格式不正确：' + file)
  return state
}

// chatId 自带平台、机器人实例、会话类型与目标。旧目录只读一次，保留原文件供回溯。
// 同一房间以前可能有多个 DSH 会话，只续接最近的一个，其余仍保留在账号归档索引。
function importSessions(cfg, file: string, state: SessionMap) {
  const seen = new Map<string, number>()
  const merge = (source: SessionMap, id: string, modified: number) => {
    for (const [key, binding] of Object.entries(source.bindings || {}))
      (state.bindings ??= {})[key] ??= binding
    for (const [chatId, entry] of Object.entries(source.chats)) {
      rememberSessions(state, chatId, entry)
      const at = Number(entry.updatedAt || entry.createdAt) || modified
      if ((seen.get(chatId) ?? -1) >= at) continue
      seen.set(chatId, at)
      state.chats[chatId] = { ...entry, personaId: entry.personaId || id }
    }
    for (const [key, at] of Object.entries(source.memoryCutoffs || {})) {
      const cutoffs = (state.memoryCutoffs ??= {})
      cutoffs[key] = Math.max(Number(cutoffs[key]) || 0, at)
    }
  }
  merge(
    state,
    dataOwner(cfg) || cfg?.persona?.current || '',
    existsSync(file) ? statSync(file).mtimeMs : 0,
  )
  for (const { id } of personaDataRoots(cfg).slice(1)) {
    const legacy = dataDir('persona-data', id, 'sessions.json')
    if (existsSync(legacy)) merge(readMap(legacy), id, statSync(legacy).mtimeMs)
  }
  state.accountRooms = true
  if (existsSync(file) || Object.keys(state.chats).length || state.bindings || state.memoryCutoffs)
    writeJson(file, state)
}

// 同一进程的多个机器人共用映射文件，遗忘边界也要同步可见。
const cutoffCache = new Map<string, Record<string, number>>()

export function createSessionStore({ getConfig, scope }: CreateSessionStoreOptions) {
  const pnow = () => personaNow(getConfig())
  const mapFile = () => dataDir('sessions.json')
  let checked = ''
  const map = () => {
    const file = mapFile()
    const state = readMap(file)
    if (checked !== file && !state.accountRooms) importSessions(getConfig(), file, state)
    checked = file
    return state
  }
  const saveMap = (m: SessionMap) => {
    const file = mapFile()
    writeJson(file, { ...m, accountRooms: true })
    cutoffCache.set(file, m.memoryCutoffs || {})
  }
  const chatDir = () => dataDir('chatlog')
  const sessionAccounts = new Map<string, string>()
  const sessionPersona = new Map<string, string>()

  const memoryCutoffs = () => {
    const file = mapFile()
    if (!cutoffCache.has(file)) cutoffCache.set(file, map().memoryCutoffs || {})
    return cutoffCache.get(file)!
  }
  function memoryResetAt(qq, account = scope) {
    if (!qq) return 0
    const cutoffs = memoryCutoffs()
    const key = account ? roomKey({ ...account, type: 'private', id: qq }) : qq
    // 旧格式没有实例信息，继续执行原有遗忘边界。
    return Math.max(Number(cutoffs[key]) || 0, Number(cutoffs[qq]) || 0)
  }
  function chatMemoryCutoff(chatId, uid) {
    const qq = isPrivateRoom(chatId) ? userOf(chatId) : isSharedRoom(chatId) ? uid : ''
    return memoryResetAt(qq, scopeOfRoom(chatId) || scope)
  }
  function isBeforeMemoryReset(chatId, uid, at) {
    const cutoff = chatMemoryCutoff(chatId, uid)
    return cutoff > 0 && (Number(at) || 0) <= cutoff
  }
  function historyVisible(chatId, uid, time) {
    const at = Number(time) || 0
    return !isBeforeMemoryReset(chatId, uid, at < 1e12 ? at * 1000 : at)
  }
  function filterHistory(chatId, messages) {
    return messages.filter(
      (message) => message && historyVisible(chatId, message.userId, message.createdAt),
    )
  }

  return {
    pnow,
    mapFile,
    map,
    saveMap,
    chatDir,
    sessionAccounts,
    sessionPersona,
    memoryCutoffs,
    memoryResetAt,
    chatMemoryCutoff,
    isBeforeMemoryReset,
    historyVisible,
    filterHistory,
  }
}
