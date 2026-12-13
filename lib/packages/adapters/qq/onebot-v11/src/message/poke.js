import { OneBotError } from "../client.js";
export function planPokes(action, target, segments, sender) {
    const steps = [];
    let message = [];
    const flush = () => {
        if (message.length)
            steps.push({ action, params: { ...target, message } });
        message = [];
    };
    for (const segment of segments) {
        if (segment.type !== 'poke') {
            message.push(segment);
            continue;
        }
        const id = String(segment.data.id || target.user_id || sender || '');
        if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 1)
            throw new Error('戳一戳需要有效的 QQ 用户 ID');
        if (target.user_id && target.user_id !== id)
            throw new Error('私聊只能戳当前接收人');
        flush();
        steps.push({
            action: 'send_poke',
            params: { user_id: Number(id), ...(target.group_id ? { group_id: target.group_id } : {}) },
        });
    }
    flush();
    return steps;
}
export async function sendPoke(params, call) {
    try {
        await call('send_poke', params, 0);
    }
    catch (error) {
        if (!(error instanceof OneBotError) || error.uncertain || error.transport)
            throw error;
        const reason = [error.data.message, error.data.wording].filter(Boolean).join(' ');
        const missingAction = Number(error.data.retcode) === 1404 ||
            /(?:unknown|unsupported|not supported|not found) (?:api|action)|(?:api|action|send_poke).*?(?:not (?:supported|found)|不存在|不支持)|不支持(?:的)?(?:\s*API|操作|动作|接口)/i.test(reason);
        if (!missingAction)
            throw error;
        await call(params.group_id ? 'group_poke' : 'friend_poke', params, 0);
    }
    return { ok: true };
}
