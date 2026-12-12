import { isSharedRoom, isPrivateRoom, userOf } from '../../../../src/core/bot/room.ts'

import { readJson, writeJson } from '../../../../src/core/store/index.ts'
import { personaDataDir, personaNow } from '../../../../src/persona/personas.ts'

import type { HarnessBinding } from '../session/ownership.ts'

export interface CreateSessionStoreOptions {
  getConfig: () => Record<string, any>
}

export function createSessionStore({ getConfig }: CreateSessionStoreOptions) {
  const pnow = () => personaNow(getConfig())
  const mapFile = (pid = pnow()) => personaDataDir(getConfig(), pid, 'sessions.json')
  const map = (
    pid?: string,
  ): {
    chats: Record<string, any>
    bindings?: Record<string, HarnessBinding>
    memoryCutoffs?: Record<string, number>
  } => readJson(mapFile(pid), () => ({ chats: {} as Record<string, any> }))
  const saveMap = (m, pid?: string) => writeJson(mapFile(pid), m)
  const chatDir = (pid = pnow()) => personaDataDir(getConfig(), pid, 'chatlog')
  const sessionAccounts = new Map<string, string>()
  const sessionPersona = new Map()

  const cutoffCache = new Map()
  const memoryCutoffs = (pid = pnow()) => {
    const file = mapFile(pid)
    if (!cutoffCache.has(file)) cutoffCache.set(file, map(pid).memoryCutoffs || {})
    return cutoffCache.get(file)
  }
  const memoryResetAt = (qq) => Number(memoryCutoffs()[qq]) || 0
  function chatMemoryCutoff(chatId, uid) {
    const qq = isPrivateRoom(chatId) ? userOf(chatId) : isSharedRoom(chatId) ? uid : ''
    return memoryResetAt(qq)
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
