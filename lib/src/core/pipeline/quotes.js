import { h, toText } from "../message/element/element.js";
import { bindDatabaseStore } from "../store/database-binding.js";
import { openQuoteIndex } from "../store/quote-index.js";
function roomKey(bot, channel) {
    return JSON.stringify([bot.platform, bot.id, bot.selfId, channel.type, channel.channelId]);
}
export function createQuoteHistory(file, database) {
    let closed = false;
    const db = bindDatabaseStore(database, (service) => openQuoteIndex(service, file()));
    async function resolve(bot, message, room, id) {
        const channelId = message.channelId;
        const cached = await (await db())?.get(room, channelId, id);
        if (cached)
            return cached;
        const ref = { id, channelId };
        let timer;
        try {
            const result = await Promise.race([
                bot.getMessage(channelId, id),
                new Promise((done) => {
                    timer = setTimeout(() => done(undefined), 1500);
                }),
            ]);
            if (closed ||
                roomKey(bot, message) !== room ||
                !result ||
                result.id !== id ||
                result.channelId !== channelId ||
                (result.channelType && result.channelType !== message.type))
                return ref;
            const updated = await (await db())?.get(room, channelId, id);
            if (updated)
                return updated;
            return {
                ...ref,
                userId: result.userId,
                content: result.content.slice(0, 8192),
                createdAt: result.createdAt,
            };
        }
        catch {
            return ref;
        }
        finally {
            clearTimeout(timer);
        }
    }
    return {
        async receive(bot, message) {
            if (closed)
                return;
            const room = roomKey(bot, message);
            const [quote] = h.select(message.elements || [], 'quote');
            const id = String(quote?.attrs.id || '');
            if (message.messageId && !closed)
                await (await db())?.record(room, message.messageId, message.userId, message.content ?? toText(message.elements || []), message.timestamp ?? Date.now());
            if (id && id !== message.messageId)
                return resolve(bot, message, room, id);
        },
        async recall(bot, message) {
            if (!closed &&
                message?.messageId &&
                message.channelId &&
                ['private', 'group', 'channel'].includes(message.type))
                await (await db())?.recall(roomKey(bot, message), message.messageId, Date.now());
        },
        close() {
            closed = true;
        },
    };
}
