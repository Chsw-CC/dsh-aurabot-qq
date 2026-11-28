import { roomKey, roomOf, userOf } from '../../../../src/core/bot/room.ts'
import { sessionKey } from '../context/context.ts'
import { personaDataRoots } from '../../../../src/persona/personas.ts'
import type { createSessionStore } from '../store/sessions.ts'
export function createSessionReset({
  scope,
  dsh,
  getConfig,
  log,
  store,
  chatLog,
  sessionToChat,
  turnState,
  bindings,
  clearSeed,
  stopTyping,
  outputSources,
  turnGuard,
  sendChain,
  isCreating,
  noticesFor,
  saidElsewhere,
  currentMedia,
  groupBuf,
}) {
  const { map, saveMap, memoryCutoffs }: ReturnType<typeof createSessionStore> = store
  const { mounted, unmount, clearSlowNotices } = bindings
  const { busy, busyTurns, busySessions, pending, running, isBusy } = turnGuard

  function resetChat(chatId, { memoryResetAt: cutoff = 0 }: { memoryResetAt?: number } = {}) {
    const reg = dsh.workspaceRegistry || dsh.get('workspaceRegistry')
    const m = map()
    const entry = m.chats[chatId]
    if (!entry && !cutoff) return false
    const qq = userOf(chatId)
    if (cutoff) m.memoryCutoffs = { ...memoryCutoffs(), [qq]: cutoff }
    delete m.chats[chatId]
    saveMap(m)
    if (cutoff) {
      memoryCutoffs()[qq] = cutoff
      chatLog.bumpRevision()
    }
    const sessions = new Set(
      [entry?.sessionId, ...(cutoff ? Object.values(entry?.sessions || {}) : [])].filter(Boolean),
    )
    for (const sessionId of sessions) {
      const key = sessionKey(sessionId)
      sessionToChat.delete(key)
      turnState.delete(key)
      if (cutoff) {
        const rec = mounted.get(key)
        if (rec) unmount(rec)
        mounted.delete(key)
        clearSeed(key)
        clearSlowNotices(key)
        stopTyping(key)
      }
      try {
        Promise.resolve(reg?.archiveSession?.(sessionId)).catch((error) =>
          log.debug('归档会话失败：', error.message),
        )
      } catch (error) {
        log.debug('归档会话失败：', error.message)
      }
    }
    outputSources.delete(chatId)
    log.info(`${chatId} 重新开始`)
    return true
  }

  function resetPersonChat(qq) {
    const chatId = roomKey({ ...scope, type: 'private', id: String(qq) })
    if (isBusy(chatId) || running.has(chatId) || sendChain.has(chatId) || isCreating(chatId)) {
      return { ok: false, message: '该私聊正在回复，请等这轮结束后再清理' }
    }
    const cutoff = Date.now()
    resetChat(chatId, { memoryResetAt: cutoff })
    clearTimeout(pending.get(chatId)?.timer)
    pending.delete(chatId)
    busy.delete(chatId)
    busyTurns.delete(chatId)
    busySessions.delete(chatId)
    noticesFor.delete(chatId)
    saidElsewhere.delete(chatId)
    currentMedia()?.clear(chatId)
    for (const [groupId, entries] of groupBuf) {
      groupBuf.set(
        groupId,
        entries.filter((entry) => entry.uid !== qq || entry.t > cutoff),
      )
    }
    return { ok: true }
  }

  function resetSessions(account: { platform: string; botId: string }) {
    const reg = dsh.workspaceRegistry || dsh.get('workspaceRegistry')
    const tasks = personaDataRoots(getConfig()).map(({ id }) => {
      const storeMap = map(id)
      const chats = Object.entries(storeMap.chats).filter(([key]) => {
        const room = roomOf(key)
        return room?.platform === account.platform && room.botId === account.botId
      })
      return { id, storeMap, chats }
    })
    const inUse = chat => isBusy(chat) || running.has(chat) || sendChain.has(chat) || isCreating(chat) || pending.has(chat)
    if (tasks.some(task => task.chats.some(([chat]) => inUse(chat)))) {
      return { ok: false, message: '该机器人正在处理消息，请等回复结束后再重试' }
    }
    const ids = new Set<string>()
    for (const { id, storeMap, chats } of tasks) {
      for (const [chat, entry] of chats) {
        for (const sid of [entry.sessionId, ...Object.values(entry.sessions || {})]) {
          if (typeof sid !== 'string' || !sid) continue
          ids.add(sid)
          const key = sessionKey(sid)
          const rec = mounted.get(key)
          if (rec) unmount(rec)
          mounted.delete(key)
          sessionToChat.delete(key)
          turnState.delete(key)
          clearSeed(key)
          clearSlowNotices(key)
          stopTyping(key)
        }
        outputSources.delete(chat)
        delete storeMap.chats[chat]
      }
      if (chats.length) saveMap(storeMap, id)
    }
    return Promise.allSettled([...ids].map(sid => Promise.resolve().then(() => reg.archiveSession(sid)))).then(results => {
      const failed = results.filter(result => result.status === 'rejected').length
      log.info(account.platform + '/' + account.botId + ' 已重新开始会话，归档 ' + (ids.size - failed) + ' 个')
      return { ok: !failed, message: failed ? '会话已重新开始，有 ' + failed + ' 个旧会话未归档' : ids.size ? '已归档 ' + ids.size + ' 个会话，下一条消息会开启新会话' : '该机器人还没有会话' }
    })
  }

  return { resetChat, resetPersonChat, resetSessions }
}
