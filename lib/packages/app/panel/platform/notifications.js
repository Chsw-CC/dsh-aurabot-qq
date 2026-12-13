import { setTimeout as delay } from 'node:timers/promises';
import { ownerRoom, primaryOwner } from "../../../../src/core/config/owners.js";
import { createNoticeRelay } from "../../../../src/chat/reply/notices/relay.js";
export function registerNoticeHandling({ ctx, getConfig, log, hub, approvalRelay }) {
    function workspaceList() {
        try {
            const reg = ctx.workspaceRegistry || ctx.get?.('workspaceRegistry');
            return reg?.list?.() || [];
        }
        catch (error) {
            return [];
        }
    }
    function workspaceOfSession(sessionId) {
        const sid = String(sessionId || '');
        if (!sid)
            return '';
        const hit = workspaceList().find((w) => (w?.sessionIds || []).some((x) => String(x) === sid));
        return hit ? String(hit.path || '') : '';
    }
    let lastNoticePush = 0;
    async function noticeText(items) {
        const list = Array.isArray(items) ? items : [];
        if (!list.length)
            return false;
        if (Date.now() - lastNoticePush < 10000)
            return false;
        const now = getConfig();
        const owner = String(now.ownerName || '主人').slice(0, 12);
        const clock = (t) => {
            const d = new Date(Number(t) || Date.now());
            const p = (n) => String(n).padStart(2, '0');
            return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
        };
        const lines = list.map((it, i) => {
            const title = String(it.title || '未命名').slice(0, 40);
            const at = clock(it.at);
            if (it.kind === 'approval')
                return `${i + 1}. [${at}] 有个会话卡在 ${it.tool || '某个工具'} 上，等他点批准（会话：${title}）`;
            const q = (it.questions || []).map((x) => x?.question).filter(Boolean)[0] || '有个问题';
            return `${i + 1}. [${at}] 有个会话在等他选方案：${String(q).slice(0, 60)}（会话：${title}）`;
        });
        try {
            const prompt = `（这是一条提示信息，通知你的主人：他电脑上有活卡住了，需要他去 DSH 界面处理。现在是 ${clock(Date.now())}。\n下面每一条都是一次单独的审批或选择请求，编号或时间不重复就是不同的事。\n${lines.join('\n')}\n用你自己的性格和语气随口跟他提一句，就当聊天里顺口提一嘴；别念条目、别像发通知。）`;
            log.info(`推送提示：${prompt.replace(/\n/g, ' | ').slice(0, 600)}`);
            await hub.pushToSession({
                chatId: ownerRoom(now),
                kind: 'private',
                userId: primaryOwner(now)?.userId ?? '',
                nickname: owner,
            }, [{ type: 'text', text: prompt }], '');
            lastNoticePush = Date.now();
            return true;
        }
        catch (error) {
            log.warn?.('上报推送失败：', error.message);
            return false;
        }
    }
    const relay = createNoticeRelay({
        getConfig,
        workspaceOf: workspaceOfSession,
        compose: noticeText,
        windowMs: (Number(getConfig().notice?.windowSec) || 8) * 1000,
        log,
    });
    async function notifyApproval(session, event, signal) {
        try {
            if (!getConfig().enabled)
                return;
            const d = event.data || {};
            const id = String(d.id || '');
            if (!id)
                return;
            if (approvalRelay?.handles(session?.id)) {
                await delay(1500, undefined, { signal });
                if (approvalRelay.askedRecently())
                    return;
            }
            let title = '';
            try {
                title = String(session?.title || '').trim();
            }
            catch (error) { }
            if (!title)
                title = String(session?.id || '').slice(-8);
            const queued = relay.announce('approval', {
                id,
                sessionId: session?.id,
                title,
                tool: d.toolName,
                reason: d.reason,
            });
            log.info(`审批上报：${d.toolName || '?'}（会话 ${String(session?.id || '').slice(-8) || '?'}）→ ${queued ? '已入队' : relay.enabled('approval', session?.id) ? '重复/已在队列' : '被开关挡掉'}`);
        }
        catch (error) {
            if (!signal?.aborted)
                log.debug?.('审批通知失败：', error.message);
        }
    }
    function noticeQuestion(session, event) {
        try {
            const d = event?.data || {};
            const sid = String(session?.id || '');
            if (!sid)
                return;
            if (event.type === 'tool/call' && d.name === 'ask_user_question') {
                const callId = String(d.callId || '');
                if (!callId)
                    return;
                let qs = [];
                try {
                    qs = JSON.parse(String(d.arguments || '{}')).questions || [];
                }
                catch (error) { }
                if (!Array.isArray(qs) || !qs.length)
                    return;
                let title = '';
                try {
                    title = String(session?.title || '').trim();
                }
                catch (error) { }
                if (!title)
                    title = sid.slice(-8);
                const id = `q:${sid}:${callId}`;
                const queued = relay?.announce('question', { id, sessionId: sid, title, questions: qs });
                log.info(`提问上报：${qs.length} 个问题（${title}）→ ${queued ? '已入队' : relay?.enabled('question', sid) ? '重复/已在队列' : '被开关挡掉'}`);
            }
            else if (event.type === 'tool/result') {
                const tcid = String(d.message?.toolCallId || d.toolCallId || '');
                if (tcid)
                    relay?.cancel(`q:${sid}:${tcid}`);
            }
        }
        catch (error) {
            log.debug?.('提问上报失败：', error.message);
        }
    }
    return { relay, workspaceList, notifyApproval, noticeQuestion };
}
