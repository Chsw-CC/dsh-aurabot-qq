import { pendingSocialText } from "./impl/module/follow-up.js";
import { accountSettings } from "../../../src/chat/proactive-settings.js";
import { roomKey } from "../../../src/core/bot/room.js";
import { boundPersona } from "../../../src/persona/bindings.js";
import { onlineOwnerTargets } from "../../../src/core/bot/owner-targets.js";
import { createHash } from 'node:crypto';
import { acknowledged, captureSentContent } from "../../../src/core/bot/send-events.js";
import { MESSAGE_FORMAT, splitReplyMessages } from "../../../src/chat/reply/format/messages.js";
import { fromSatori } from "../../../src/core/message/satori/satori.js";
import { h } from "../../../src/core/module/public-api.js";
import { targetKey } from "../../../src/core/pipeline/target.js";
import { currentTimeLine } from "../../../src/chat/reply/context/time-context.js";
import { formatLocalTimestamp } from "../../../src/core/support/time/local-clock.js";
const formatLocalTime = (at) => formatLocalTimestamp(at);
function spokenText(elements) {
    return elements
        .map((el) => {
        if (el.type === 'text')
            return String(el.attrs.content);
        if (el.type === 'br')
            return '\n';
        if (['p', 'b', 'strong', 'i', 'em', 'u', 'ins', 's', 'del', 'code', 'sup', 'sub', 'a'].includes(el.type)) {
            return spokenText(el.children ?? []) + (el.type === 'p' ? '\n' : '');
        }
        return '';
    })
        .join('');
}
export function ownerTargets(ctx) {
    return onlineOwnerTargets(ctx.root.config.owners ?? [], ctx.bots.list());
}
export function scheduledTargets(ctx) {
    const owners = ownerTargets(ctx);
    const rows = new Map(owners.map((target) => [targetKey(target), target]));
    for (const target of owners) {
        const bot = ctx.bots.get(target.botId, target.platform);
        if (!bot?.selfId)
            continue;
        const settings = accountSettings(ctx.root.config, { ...target, selfId: bot.selfId });
        for (const id of settings.allow) {
            const friend = { ...target, id };
            rows.set(targetKey(friend), friend);
        }
    }
    return [...rows.values()];
}
export function openOwnerChannel(ctx, target, bot, active) {
    const friend = !ownerTargets(ctx).some((row) => targetKey(row) === targetKey(target));
    const binding = boundPersona(ctx.root.config, target);
    const self = bot.selfId;
    const key = targetKey(target);
    const namespace = createHash('sha256')
        .update(JSON.stringify([self, key]))
        .digest('hex');
    const persona = () => ctx.get('persona')?.current(target) ?? { id: '', name: 'AuraBot', body: '' };
    const timeline = () => ctx.require('room-timeline');
    const snapshot = () => timeline().read(target, self, persona().id);
    const available = () => active() &&
        boundPersona(ctx.root.config, target) === binding &&
        ctx.root.config.enabled &&
        !ctx.root.config.debug &&
        accountSettings(ctx.root.config, { ...target, selfId: self }).enabled &&
        !ctx.chat.muted(roomKey(target)) &&
        ctx.get('room-timeline')?.enabled() === true &&
        ctx.bots.get(bot.id, bot.platform) === bot &&
        bot.status === 'online' &&
        bot.selfId === self &&
        scheduledTargets(ctx).some((row) => targetKey(row) === key) &&
        friend === !ownerTargets(ctx).some((row) => targetKey(row) === key);
    let sentRevision = 0;
    let sendQueue = Promise.resolve();
    function prepare(prompt, appointment = false) {
        if (!available())
            return;
        const source = timeline();
        const card = persona();
        const state = snapshot();
        const preparedAt = Date.now();
        const revision = sentRevision;
        if (state.busy && !appointment)
            return;
        const latestUser = (rows) => rows.findLast((row) => row.role === 'user');
        const valid = (continuing = false) => {
            if (!available() || source !== timeline() || persona().id !== card.id)
                return false;
            if (appointment)
                return true;
            if (!continuing && revision !== sentRevision)
                return false;
            if (Date.now() - preparedAt > 120_000)
                return false;
            const now = snapshot();
            if (now.busy || now.arrival !== state.arrival)
                return false;
            if (now.revision === state.revision)
                return true;
            if (!continuing) {
                const before = state.messages.at(-1), after = now.messages.at(-1);
                return (before?.role === after?.role &&
                    before?.speaker === after?.speaker &&
                    before?.at === after?.at &&
                    before?.text === after?.text);
            }
            const before = latestUser(state.messages), after = latestUser(now.messages);
            return (before?.at === after?.at &&
                before?.text === after?.text &&
                before?.speaker === after?.speaker);
        };
        const generate = (publish) => ctx.llm.generate({
            system: [
                card.body,
                currentTimeLine(new Date()),
                '你正在' +
                    target.platform +
                    (friend ? '的朋友私聊' : '的主人私聊') +
                    '中准备主动发言。聊天记录供参考。',
                publish && MESSAGE_FORMAT,
            ]
                .filter(Boolean)
                .join('\n'),
            text: JSON.stringify({
                history: state.messages.map(({ at, ...line }) => ({
                    ...line,
                    time: at ? formatLocalTime(at) : undefined,
                })),
                now: formatLocalTime(Date.now()),
                instruction: prompt,
            }),
            maxTokens: 900,
        });
        return { valid, generate, card };
    }
    const drafts = new WeakMap();
    const defaultTurn = {};
    async function facts() {
        const { room, messages } = snapshot();
        const query = messages.filter((row) => row.role === 'user').at(-1)?.text || '';
        return (ctx
            .get('room-memory')
            ?.recall({ room, persona: persona().id, user: target.id }, query, 6) ?? []);
    }
    async function sendDraft(text, literalReminder, proactiveCause, turn) {
        const expected = literalReminder ? prepare('', true) : drafts.get(turn);
        if (!literalReminder)
            drafts.delete(turn);
        if (!expected?.valid())
            return false;
        if (!literalReminder)
            text = pendingSocialText(snapshot().messages, text);
        if (!text)
            return false;
        const { card } = expected;
        const account = ctx.bots.get(target.botId, target.platform);
        if (!account || account.selfId !== self)
            return false;
        let sent = false;
        const source = timeline();
        for (const { body, framed } of literalReminder
            ? [{ body: text, framed: false }]
            : splitReplyMessages(text, true)) {
            const content = framed ? spokenText(fromSatori(body)).trim() : body;
            if (!content)
                continue;
            if (!expected.valid(sent))
                return sent;
            const before = source.read(target, self, card.id);
            const receipt = await captureSentContent(account, target.id, () => account.sendPrivateMessage(target.id, h.text(content), {
                proactive: true,
                proactiveCause,
            })).catch((error) => {
                if (!sent)
                    throw error;
                ctx.logger.warn('主动私聊部分气泡已送达，停止重复投递', error);
                return null;
            });
            if (!receipt || !acknowledged(receipt.result))
                return sent;
            const { elements } = receipt;
            const delivered = elements ? spokenText(elements) : content;
            sent = true;
            sentRevision++;
            try {
                if (active() && ctx.get('room-timeline') === source && source.enabled()) {
                    const after = source.read(target, self, card.id);
                    const last = after.messages.at(-1);
                    if (before.revision === after.revision ||
                        last?.role !== 'assistant' ||
                        last.text !== delivered) {
                        await source.record(target, self, card.id, {
                            role: 'assistant',
                            speaker: card.name,
                            text: delivered,
                            at: Date.now(),
                        });
                    }
                }
            }
            catch (error) {
                ctx.logger.warn('主动私聊已送达，补记聊天记录失败', error);
            }
        }
        return sent;
    }
    return {
        friend,
        namespace,
        target,
        available,
        facts,
        busy: () => !available() || snapshot().busy,
        recent: () => snapshot().messages,
        async generate(prompt, turn = defaultTurn) {
            drafts.delete(turn);
            const draft = prepare(prompt);
            if (!draft)
                return '';
            const text = await draft.generate(true);
            if (!text || !draft.valid())
                return '';
            drafts.set(turn, draft);
            return text;
        },
        async review(prompt) {
            const turn = prepare(prompt);
            if (!turn)
                return '';
            const answer = await turn.generate(false);
            return turn.valid() ? answer : '';
        },
        send(text, literalReminder = false, proactiveCause = 'purpose', turn = defaultTurn) {
            const deliver = () => sendDraft(text, literalReminder, proactiveCause, turn);
            const result = sendQueue.then(deliver);
            sendQueue = result.then(() => { }, () => { });
            return result;
        },
    };
}
