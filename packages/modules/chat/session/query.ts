import { mappedIds, sameLogin } from './ownership.ts'
import { isPrivateRoom, scopeOfRoom, userOf } from '../../../../src/core/bot/room.ts'

export interface SessionQueryDeps {
  getConfig: () => any
  isOwner: (cfg: any, userId: string, where?: any) => boolean
  sessionKey: (id: string) => string
  turnState: any
  sessionAccounts?: Map<string, string>
  sessionToChat: any
  sessionPersona: any
  mounted: any
  busy: any
  isBusy: (chatId: string) => boolean
  running: any
  systemStarting: any
  map: () => any
  scope?: { platform: string; botId: string }
  bot?: () => { selfId?: string }
}

export function createSessionQuery(deps: SessionQueryDeps) {
  const {
    getConfig,
    isOwner,
    sessionKey,
    turnState,
    sessionToChat,
    sessionPersona,
    mounted,
    busy,
    isBusy,
    running,
    systemStarting,
    map,
    scope,
  } = deps

  function ownRoom(chatId: string, entry): boolean {
    if (!scope) return true
    const owner = entry?.account || scopeOfRoom(chatId)
    return sameLogin(owner, { ...scope, selfId: deps.bot?.()?.selfId })
  }

  function chatOfSession(sessionId: string): string {
    const key = sessionKey(sessionId)
    const live = sessionToChat.get(key)
    const login = deps.sessionAccounts?.get(key)
    if (live && (!login || deps.bot?.()?.selfId === login)) return live
    return findSession(key)?.chatId || ''
  }

  function findSession(key: string): { chatId: string; persona: string } | null {
    for (const [chatId, entry] of Object.entries<any>(map().chats || {})) {
      if (!ownRoom(chatId, entry) || !mappedIds(entry).some((sid) => sessionKey(sid) === key))
        continue
      const mode = Object.keys(entry.sessions || {}).find(
        (m) => sessionKey(entry.sessions[m]) === key,
      )
      const persona =
        entry.personas?.[mode]?.id || entry.personaId || getConfig().persona?.current || ''
      sessionPersona.set(key, persona)
      return { chatId, persona }
    }
    return null
  }

  function ownerPrivateChat(sessionId: string): boolean {
    try {
      const chatId = chatOfSession(sessionId)
      return isPrivateRoom(chatId) && isOwner(getConfig(), userOf(chatId), { chatId })
    } catch {
      return false
    }
  }

  function turnHasOwner(sessionId: string): boolean {
    const st = turnState.get(sessionKey(sessionId))
    if (st && st.directOwner) return true
    if (
      st &&
      [...st.senders].some((u: string) =>
        isOwner(getConfig(), u, { chatId: chatOfSession(sessionId) }),
      )
    )
      return true
    return ownerPrivateChat(sessionId)
  }

  function turnSenders(sessionId: string): string[] {
    return [...(turnState.get(sessionKey(sessionId))?.senders || [])]
  }

  function turnSendersAllOwner(sessionId: string, state?: any): boolean {
    const st = state || turnState.get(sessionKey(sessionId))
    if (!st?.senders.size) return Boolean(st?.directOwner) || ownerPrivateChat(sessionId)
    return [...st.senders, ...(st.authoritySenders || [])].every((u: string) =>
      isOwner(getConfig(), u, { chatId: chatOfSession(sessionId) }),
    )
  }

  function turnDirectFromOwner(sessionId: string): boolean {
    const st = turnState.get(sessionKey(sessionId))
    const uid = String(st?.directRequester?.uid || '')
    return Boolean(
      uid &&
      st?.senders.has(uid) &&
      isOwner(getConfig(), uid, { chatId: chatOfSession(sessionId) }),
    )
  }

  function personaOf(sessionId: string): string {
    const key = sessionKey(sessionId)
    return sessionPersona.get(key) || findSession(key)?.persona || ''
  }

  function hubBusy(): boolean {
    return (
      [...busy.keys()].some(isBusy) ||
      running.size > 0 ||
      systemStarting.size > 0 ||
      [...turnState.values()].some((st: any) => st.system && st.system.timedOutAt == null)
    )
  }

  function isOwnedSession(sessionId: string): boolean {
    if (chatOfSession(sessionId)) return true
    return mounted.has(sessionKey(sessionId))
  }

  return {
    chatOfSession,
    findSession,
    ownerPrivateChat,
    turnHasOwner,
    turnSenders,
    turnSendersAllOwner,
    turnDirectFromOwner,
    personaOf,
    hubBusy,
    isOwnedSession,
  }
}
