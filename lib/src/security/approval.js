import { isOwnerRoom } from "../core/config/owners.js";
import { roomId } from "../core/bot/room.js";
const APPROVE_RE = /^(确认|批准|同意|允许)$/;
const REJECT_RE = /^(取消|拒绝)$/;
export function createApprovalRelay({ getConfig, deliver, chatOfSession, timeoutMs = 5 * 60_000, log, } = {}) {
    const queue = [];
    let disposed = false;
    let lastAsked = 0;
    const send = (room, text) => Promise.resolve()
        .then(() => deliver(room, text))
        .catch((error) => log?.warn?.('审批消息没发出去：', error.message));
    function handles(sessionId) {
        const cfg = getConfig();
        return (!disposed &&
            cfg.enabled &&
            cfg.approvalViaChat === true &&
            isOwnerRoom(cfg, chatOfSession(sessionId)));
    }
    function ask(item) {
        const left = queue.length - 1;
        const lines = ['【要授权】' + (item.toolName || '未知工具')];
        if (item.reason)
            lines.push('原因：' + String(item.reason).slice(0, 300));
        const waitText = timeoutMs >= 60_000
            ? `${Math.round(timeoutMs / 60_000)} 分钟`
            : `${Math.max(1, Math.round(timeoutMs / 1000))} 秒`;
        lines.push(`回复「确认」批准这一次，回复「取消」拒绝；${waitText}没回就不批。` +
            (left ? `后面还有 ${left} 条。` : ''));
        item.timer = setTimeout(() => {
            settle(item, 'unavailable');
            send(item.room, `「${item.toolName}」的授权超时了，没有批准。`);
        }, timeoutMs);
        send(item.room, lines.join('\n'));
    }
    function settle(item, outcome) {
        const i = queue.indexOf(item);
        if (i < 0)
            return false;
        queue.splice(i, 1);
        clearTimeout(item.timer);
        item.signal?.removeEventListener?.('abort', item.onAbort);
        item.resolve(outcome);
        if (i === 0 && queue.length)
            ask(queue[0]);
        return true;
    }
    const deadlines = new Set();
    function withDeadline(request, next) {
        return new Promise((resolve, reject) => {
            const cancel = () => {
                clearTimeout(timer);
                deadlines.delete(cancel);
                resolve('unavailable');
            };
            deadlines.add(cancel);
            const timer = setTimeout(() => {
                log?.warn?.(`「${request.toolName}」的授权一直没人答，按没批准处理`);
                cancel();
            }, timeoutMs);
            Promise.resolve()
                .then(next)
                .then(resolve, reject)
                .finally(() => {
                clearTimeout(timer);
                deadlines.delete(cancel);
            });
        });
    }
    function onRequest(request, next) {
        const sessionId = request?.agent?.session?.id;
        if (!handles(sessionId))
            return !disposed && chatOfSession(sessionId) ? withDeadline(request, next) : next();
        lastAsked = Date.now();
        return new Promise((resolve) => {
            const item = {
                toolName: request.toolName,
                reason: request.reason,
                signal: request.signal,
                room: chatOfSession(sessionId),
                resolve,
                timer: null,
            };
            item.onAbort = () => settle(item, 'cancelled');
            request.signal?.addEventListener?.('abort', item.onAbort, { once: true });
            queue.push(item);
            if (queue.length === 1)
                ask(item);
            Promise.resolve()
                .then(next)
                .then((rawOutcome) => {
                const outcome = rawOutcome;
                if (outcome !== 'unavailable' && settle(item, outcome))
                    send(item.room, `「${item.toolName}」已经在 DSH 里处理了。`);
            }, () => { });
        });
    }
    function handleReply(chatId, userId, text) {
        if (!queue.length || chatId !== queue[0].room || roomId(chatId) !== String(userId))
            return false;
        const word = String(text || '').trim();
        const outcome = APPROVE_RE.test(word) ? 'allowed-once' : REJECT_RE.test(word) ? 'rejected' : '';
        if (!outcome)
            return false;
        const item = queue[0];
        settle(item, outcome);
        send(item.room, outcome === 'allowed-once' ? `批准了这一次：${item.toolName}` : `拒绝了：${item.toolName}`);
        return true;
    }
    function clear() {
        for (const cancel of deadlines)
            cancel();
        for (const item of [...queue].reverse())
            settle(item, 'unavailable');
    }
    function dispose() {
        disposed = true;
        clear();
    }
    return {
        onRequest,
        clear,
        handleReply,
        handles,
        dispose,
        pending: () => queue.length,
        askedRecently: () => Date.now() - lastAsked < 10_000,
    };
}
