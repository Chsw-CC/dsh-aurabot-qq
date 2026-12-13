import { AsyncLocalStorage } from 'node:async_hooks';
const conversations = new WeakMap();
export function observeChannel(bot, channel, target) {
    let rooms = conversations.get(bot);
    if (!rooms)
        conversations.set(bot, (rooms = new Map()));
    const old = rooms.get(channel);
    rooms.delete(channel);
    rooms.set(channel, old === undefined || (old?.type === target.type && old.id === target.id) ? { ...target } : null);
    if (rooms.size > 4096)
        rooms.delete(rooms.keys().next().value);
}
export function knownChannel(bot, id) {
    return conversations.get(bot)?.get(id);
}
const deliveryContent = new AsyncLocalStorage();
export async function captureSentContent(bot, id, send) {
    const record = { bot, id };
    const result = await deliveryContent.run(record, send);
    return { result, elements: record.elements };
}
const receipts = new WeakSet();
export function sentIds(result) {
    const ids = acknowledged(result)
        ? messageIds(result).flatMap((receipt) => (receipt.id ? [receipt.id] : []))
        : [];
    receipts.add(ids);
    return ids;
}
export function isSendReceipt(value) {
    return Array.isArray(value) && receipts.has(value);
}
const current = new AsyncLocalStorage();
export function withSendTarget(bot, target, send) {
    return current.run({
        bot,
        platform: target.platform,
        target,
        type: target.type,
        channelId: target.type === 'private' ? undefined : target.id,
        isPrivate: target.type === 'private',
    }, send);
}
export const currentSendSession = () => current.getStore();
export const withSendSession = (session, send) => current.run(session, send);
export function acknowledged(result) {
    if (result === false || result === null)
        return false;
    if (!result || typeof result !== 'object')
        return true;
    const receipt = result;
    return (receipt.ok !== false &&
        !receipt.simulated &&
        !receipt.queued &&
        !receipt.skipped &&
        !receipt.cancelled);
}
export function messageIds(result) {
    if (Array.isArray(result))
        return result.flatMap(messageIds);
    if (typeof result === 'string' || typeof result === 'number')
        return [{ id: String(result) }];
    if (!result || typeof result !== 'object')
        return [];
    const receipt = result;
    const id = receipt.id ?? receipt.message_id;
    return id == null ? [] : [{ id: String(id), channelId: receipt.channel?.id ?? receipt.channelId }];
}
export function createSendEvents(claim, emit) {
    return async function deliver(bot, type, id, elements, send) {
        const context = current.getStore();
        const same = context?.bot.id === bot.id &&
            context.platform === bot.platform &&
            context.target.id === id &&
            context.isPrivate === (type === 'private');
        const target = {
            platform: bot.platform,
            botId: bot.id,
            id,
            type: same ? context.type : type,
        };
        const data = {
            bot,
            target,
            platform: bot.platform,
            botId: bot.id,
            type: target.type,
            channelId: same ? context.channelId : type === 'private' ? undefined : id,
            userId: type === 'private' ? id : undefined,
            elements: structuredClone(elements),
        };
        const event = {
            ...data,
            target: { ...target },
            elements: structuredClone(data.elements),
        };
        const before = JSON.stringify(event.elements);
        if (await claim('before-send', event))
            return { ok: false, cancelled: true };
        const after = JSON.stringify(event.elements);
        const changed = before !== after;
        if (changed) {
            data.elements = structuredClone(event.elements);
            if (!data.elements.length)
                return { ok: false, skipped: true };
        }
        const result = await send(data.elements, changed);
        if (acknowledged(result)) {
            const observer = deliveryContent.getStore();
            if (observer &&
                observer.bot.id === bot.id &&
                observer.bot.platform === bot.platform &&
                observer.id === id)
                observer.elements = data.elements;
            const ids = messageIds(result);
            const emitted = new Set();
            for (const receipt of ids.length ? ids : [{}]) {
                const channelId = receipt.channelId ?? data.channelId;
                const key = JSON.stringify([channelId, receipt.id]);
                if (emitted.has(key))
                    continue;
                emitted.add(key);
                emit('send', { ...data, channelId, messageId: receipt.id });
            }
        }
        return result;
    };
}
