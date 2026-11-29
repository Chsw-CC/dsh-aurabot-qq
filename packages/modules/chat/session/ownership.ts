import { scopeOfRoom } from '../../../../src/core/bot/room.ts'
import { personaDataRoots } from '../../../../src/persona/personas.ts'
import { sessionKey } from '../context/context.ts'
import { createSessionStore } from '../store/sessions.ts'

export interface SessionAccount {
  platform: string
  botId: string
  selfId?: string
}

export interface HarnessBinding extends SessionAccount {
  chatId: string
  sessionId: string
}

export function sameLogin(left: SessionAccount | null, right: SessionAccount) {
  return left?.platform === right.platform && left.botId === right.botId &&
    (!left.selfId || !right.selfId || left.selfId === right.selfId)
}

export function mappedIds(entry): string[] {
  return [...new Set([entry?.sessionId, ...Object.values(entry?.sessions || {})]
    .filter((id): id is string => typeof id === 'string' && Boolean(id)))]
}

// Keep the Harness IDs even when changing presets or replacing an unrestorable session.
export function rememberSessions(state, chatId: string, entry) {
  const owner = entry?.account || scopeOfRoom(chatId)
  if (!owner) return
  for (const sessionId of mappedIds(entry)) {
    state.bindings ??= {}
    const key = sessionKey(sessionId)
    const saved = state.bindings[key]
    if (!saved || (!saved.selfId && owner.selfId && sameLogin(saved, owner))) {
      state.bindings[key] = { ...owner, sessionId, chatId }
    }
  }
}

export async function migrateSessionTitles(dsh, getConfig, log) {
  const controller = dsh.get('sessionController')
  const registry = dsh.workspaceRegistry || dsh.get('workspaceRegistry')
  if (!controller?.rename || !registry?.list) return
  const visible = new Map<string, string>()
  const archived = new Set((registry.archivedSessionIds || []).map(sessionKey))
  for (const ws of registry.list()) {
    for (const sid of ws.sessionIds || []) {
      if (!archived.has(sessionKey(sid))) visible.set(sessionKey(sid), sid)
    }
  }
  const store = createSessionStore({ getConfig })
  for (const { id } of personaDataRoots(getConfig())) {
    for (const [chatId, entry] of Object.entries(store.map(id).chats)) {
      const platform = entry.account?.platform || scopeOfRoom(chatId)?.platform
      if (!/^QQ(?= [私群·])/.test(entry.title || '')) continue
      const prefix = platform || (chatId.startsWith('system:') ? '后台' : '')
      if (!prefix || prefix === 'QQ') continue
      const title = entry.title.replace(/^QQ/, () => prefix)
      try {
        for (const sid of mappedIds(entry)) {
          const registered = visible.get(sessionKey(sid))
          if (!registered) continue
          const titleService = dsh.get('sessionTitle')
          if (titleService?.get && controller.resolveAgent) {
            const { agent } = await controller.resolveAgent(registered)
            const current = agent?.session && titleService.get(agent.session)?.title
            if (current && current.replace(/（调试）$/, '') !== entry.title.replace(/（调试）$/, '')) continue
          }
          const base = title.replace(/（调试）$/, '')
          const debug = entry.sessions?.debug === sid || (sid === entry.sessionId && entry.mode === 'debug')
          await controller.rename({ sessionId: registered, title: base + (debug ? '（调试）' : '') })
        }
        const latest = store.map(id)
        if (latest.chats[chatId]?.sessionId === entry.sessionId && latest.chats[chatId]?.title === entry.title) {
          latest.chats[chatId].title = title
          store.saveMap(latest, id)
        }
      } catch (error) {
        log.warn('迁移 Harness 会话标题失败：' + error.message)
      }
    }
  }
}
