import { roomOf, isSharedRoom, sharedRoomId } from "../../../../src/core/bot/room.js";
import { sessionKey } from "../context/context.js";
import { levelFor, presetFor, groupResponseMode } from "../../../../src/chat/policy/rules/access.js";
export function createTurnState(deps) {
    const { getConfig, log, map, assertActive } = deps;
    const pending = new Map();
    const busy = new Map();
    const BUSY_MAX_MS = 4 * 60_000;
    const RANK = { engaged: 1, interject: 2, must: 3 };
    const busySessions = new Map();
    const busyTurns = new Map();
    const running = new Map();
    function policyLevel(cfg, chatId) {
        const room = roomOf(chatId);
        const direct = room?.kind === 'private';
        return levelFor(cfg, {
            chatId,
            kind: direct ? 'private' : 'group',
            userId: direct ? room.id : '',
            groupId: direct ? '' : room?.id,
        });
    }
    function turnSignature(chatId) {
        const cfg = getConfig();
        const level = policyLevel(cfg, chatId);
        return `${cfg.debug ? 'debug' : 'live'}:${level}:${presetFor(level, cfg)}`;
    }
    function isCurrentSession(chatId, key) {
        const cfg = getConfig();
        const cur = map().chats[chatId];
        if (!cur ||
            sessionKey(cur.sessionId) !== key ||
            (cur.mode || 'live') !== (cfg.debug ? 'debug' : 'live'))
            return false;
        if (roomOf(chatId)) {
            const level = policyLevel(cfg, chatId);
            if (cur.level !== level || cur.preset !== presetFor(level, cfg))
                return false;
        }
        return true;
    }
    function groupChatAllowed(chatId) {
        return (!isSharedRoom(chatId) ||
            groupResponseMode(getConfig(), sharedRoomId(chatId), { chatId }) === 'chat');
    }
    function checkTurn(chatId, token) {
        assertActive();
        if (token &&
            (token.superseded || !groupChatAllowed(chatId) ||
                busyTurns.get(chatId) !== token ||
                token.signature !== turnSignature(chatId))) {
            throw new Error('会话模式已切换，取消旧轮次提交');
        }
    }
    const isBusy = (chatId) => {
        if (!busy.has(chatId))
            return false;
        const token = busyTurns.get(chatId);
        if (token && token.signature !== turnSignature(chatId))
            return false;
        const key = busySessions.get(chatId);
        if (key && !isCurrentSession(chatId, key))
            return false;
        return (key && running.get(chatId) === key) || Date.now() - busy.get(chatId) < BUSY_MAX_MS;
    };
    const runningTimers = new Map();
    const turnMaxMs = () => {
        const mins = Number(getConfig()?.chat?.turnTimeoutMinutes);
        if (!Number.isFinite(mins))
            return 30 * 60_000;
        if (mins <= 0)
            return 0;
        return mins * 60_000;
    };
    function markRunning(chatId, key) {
        if (key)
            running.set(chatId, key);
        const old = runningTimers.get(chatId);
        if (old) {
            clearTimeout(old);
            runningTimers.delete(chatId);
        }
        const limit = turnMaxMs();
        if (!limit)
            return;
        const timer = setTimeout(() => {
            if (!key || running.get(chatId) !== key)
                return;
            running.delete(chatId);
            runningTimers.delete(chatId);
            log.warn(`${chatId}：这一轮超过 ${Math.round(limit / 60000)} 分钟没结束，强制放开（后面的消息不会再被塞进卡住的轮次）`);
        }, limit);
        timer.unref?.();
        runningTimers.set(chatId, timer);
    }
    function clearRunning(chatId, key) {
        if (key && running.get(chatId) !== key)
            return;
        running.delete(chatId);
        const timer = runningTimers.get(chatId);
        if (timer) {
            clearTimeout(timer);
            runningTimers.delete(chatId);
        }
    }
    function dispose() {
        for (const entry of pending.values())
            clearTimeout(entry.timer);
        for (const timer of runningTimers.values())
            clearTimeout(timer);
        pending.clear();
        runningTimers.clear();
        busy.clear();
        busyTurns.clear();
        busySessions.clear();
        running.clear();
    }
    return {
        dispose,
        pending,
        busy,
        busySessions,
        busyTurns,
        running,
        runningTimers,
        BUSY_MAX_MS,
        RANK,
        turnSignature,
        isCurrentSession,
        groupChatAllowed,
        checkTurn,
        isBusy,
        turnMaxMs,
        markRunning,
        clearRunning,
    };
}
