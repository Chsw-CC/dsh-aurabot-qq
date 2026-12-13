import { mappedIds, sameLogin } from "./ownership.js";
import { isPrivateRoom, scopeOfRoom, userOf } from "../../../../src/core/bot/room.js";
export function createSessionQuery(deps) {
    const { getConfig, isOwner, sessionKey, turnState, sessionToChat, sessionPersona, mounted, busy, isBusy, running, systemStarting, map, scope, } = deps;
    function ownRoom(chatId, entry) {
        if (!scope)
            return true;
        const owner = entry?.account || scopeOfRoom(chatId);
        return sameLogin(owner, { ...scope, selfId: deps.bot?.()?.selfId });
    }
    function chatOfSession(sessionId) {
        const key = sessionKey(sessionId);
        const live = sessionToChat.get(key);
        const login = deps.sessionAccounts?.get(key);
        if (live && (!login || deps.bot?.()?.selfId === login))
            return live;
        return findSession(key)?.chatId || '';
    }
    function findSession(key) {
        for (const [chatId, entry] of Object.entries(map().chats || {})) {
            if (!ownRoom(chatId, entry) || !mappedIds(entry).some((sid) => sessionKey(sid) === key))
                continue;
            const mode = Object.keys(entry.sessions || {}).find((m) => sessionKey(entry.sessions[m]) === key);
            const persona = entry.personas?.[mode]?.id || entry.personaId || getConfig().persona?.current || '';
            sessionPersona.set(key, persona);
            return { chatId, persona };
        }
        return null;
    }
    function ownerPrivateChat(sessionId) {
        try {
            const chatId = chatOfSession(sessionId);
            return isPrivateRoom(chatId) && isOwner(getConfig(), userOf(chatId), { chatId });
        }
        catch {
            return false;
        }
    }
    function turnHasOwner(sessionId) {
        const st = turnState.get(sessionKey(sessionId));
        if (st && st.directOwner)
            return true;
        if (st &&
            [...st.senders].some((u) => isOwner(getConfig(), u, { chatId: chatOfSession(sessionId) })))
            return true;
        return ownerPrivateChat(sessionId);
    }
    function turnSenders(sessionId) {
        return [...(turnState.get(sessionKey(sessionId))?.senders || [])];
    }
    function turnSendersAllOwner(sessionId, state) {
        const st = state || turnState.get(sessionKey(sessionId));
        if (!st?.senders.size)
            return Boolean(st?.directOwner) || ownerPrivateChat(sessionId);
        return [...st.senders, ...(st.authoritySenders || [])].every((u) => isOwner(getConfig(), u, { chatId: chatOfSession(sessionId) }));
    }
    function turnDirectFromOwner(sessionId) {
        const st = turnState.get(sessionKey(sessionId));
        const uid = String(st?.directRequester?.uid || '');
        return Boolean(uid &&
            st?.senders.has(uid) &&
            isOwner(getConfig(), uid, { chatId: chatOfSession(sessionId) }));
    }
    function personaOf(sessionId) {
        const key = sessionKey(sessionId);
        return sessionPersona.get(key) || findSession(key)?.persona || '';
    }
    function hubBusy() {
        return ([...busy.keys()].some(isBusy) ||
            running.size > 0 ||
            systemStarting.size > 0 ||
            [...turnState.values()].some((st) => st.system && st.system.timedOutAt == null));
    }
    function isOwnedSession(sessionId) {
        if (chatOfSession(sessionId))
            return true;
        return mounted.has(sessionKey(sessionId));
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
    };
}
