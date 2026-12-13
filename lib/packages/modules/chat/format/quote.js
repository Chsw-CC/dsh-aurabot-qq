import { parseInbound } from "../events/parse.js";
import { roomOf, targetForAccount } from "../../../../src/core/bot/room.js";
import { QUOTE_FORWARD_MAX_CHARS } from "../context/context.js";
export function createQuoteResolver({ currentMedia, bot, log, selfId, faceName, historyVisible, imagesOf, quoteSource = undefined, }) {
    const QUOTE_CACHE_MAX = 200;
    const usable = (el) => [el?.attrs?.url, el?.attrs?.file].some((x) => typeof x === 'string' &&
        (/^https?:\/\//i.test(x) ||
            /^data:image\/[\w.+-]+;base64,/i.test(x) ||
            x.startsWith('base64://') ||
            x.startsWith('file://') ||
            /^[a-zA-Z]:[\\/]/.test(x)));
    const needsHistory = (parsed) => [...parsed.images, ...parsed.stickers].some((el) => !usable(el));
    async function fromHistory(account, room, id, current, channelId) {
        const attempts = /^-?\d+$/.test(id) ? [{ next: id, limit: 5 }, { limit: 30 }] : [{ limit: 30 }];
        for (const query of attempts) {
            if (!current())
                return null;
            try {
                const list = await account.getMessageList(channelId || room.id, {
                    address: !channelId && room.kind === 'private' ? 'user' : 'channel',
                    channelType: room.kind,
                    ...query,
                });
                const hit = list.find((m) => String(m?.id ?? '') === id &&
                    (!channelId || !m.channelId || String(m.channelId) === channelId) &&
                    (!m.channelType || m.channelType === room.kind));
                if (hit)
                    return hit;
            }
            catch (error) {
                log.debug(`引用消息历史也拉不到（${id}）：`, error.message);
            }
        }
        return null;
    }
    const parse = (account, room, message) => parseInbound({
        bot: { platform: account.platform, id: account.id, selfId: account.selfId },
        type: room.kind,
        channelId: room.id,
        userId: String(message.userId ?? ''),
        userName: message.userName,
        elements: message.elements || [],
    }, faceName);
    async function quotedInfo(replyId, ctx = null) {
        const id = String(replyId || '');
        const quoteCache = currentMedia()?.quotes;
        if (!id || !quoteCache)
            return null;
        const chatId = ctx?.chatId || '';
        const room = roomOf(chatId);
        if (!room || ctx?.quoteDeleted || (ctx?.quote?.id === id && ctx.quote.deletedAt))
            return null;
        const key = `${chatId}|${id}`;
        if (quoteCache.has(key)) {
            const cached = quoteCache.get(key);
            if (cached.deleted || !historyVisible(chatId, cached.uid, cached.time))
                return null;
            cached.at = Date.now();
            quoteCache.delete(key);
            quoteCache.set(key, cached);
            return cached;
        }
        const current = () => currentMedia()?.quotes === quoteCache;
        const out = {
            ok: false,
            who: '',
            uid: '',
            text: '',
            source: '',
            images: [],
            stickers: [],
            records: 0,
            isBot: false,
            at: 0,
            chatId,
            time: 0,
        };
        const account = bot();
        try {
            if (!account)
                throw new Error('没有可用的 bot');
            const channelId = ctx?.channelId || room.id;
            let message;
            try {
                message = await account.getMessage(channelId, id);
            }
            catch (error) {
                log.debug(`引用原消息没拉到（${id}）：`, error.message);
            }
            if (!current())
                return null;
            if (!message || String(message.id ?? '') !== id)
                message = await fromHistory(account, room, id, current, ctx?.channelId);
            const cached = ctx?.quote;
            if (!message &&
                cached?.id === id &&
                cached.channelId === channelId &&
                !cached.deletedAt &&
                cached.content) {
                message = { ...cached, elements: [{ type: 'text', attrs: { content: cached.content } }] };
            }
            if (!current() ||
                (message?.channelId && ctx?.channelId && String(message.channelId) !== channelId) ||
                (message?.channelType && message.channelType !== room.kind))
                return null;
            const target = targetForAccount(chatId, account);
            if (target &&
                account.selfId &&
                (!message?.userId || String(message.userId) === String(account.selfId))) {
                try {
                    const source = quoteSource?.({ target, selfId: String(account.selfId), messageId: id });
                    if (typeof source?.text === 'string' &&
                        Number.isFinite(source.at) &&
                        source.at > 0 &&
                        historyVisible(chatId, account.selfId, source.at)) {
                        out.source = source.text.slice(0, 4096);
                        message ??= {
                            id,
                            channelId,
                            createdAt: source.at,
                            userId: account.selfId,
                            userName: account.name,
                        };
                    }
                }
                catch (error) {
                    log.debug('读取引用消息的来源失败：', error.message);
                }
            }
            if (!message)
                return null;
            out.time = Number(message.createdAt) || 0;
            out.uid = String(message.userId ?? '');
            if (out.time && !historyVisible(chatId, out.uid, out.time))
                return null;
            out.who = String(message.userName || out.uid || '某人');
            let parsed = parse(account, room, message);
            if (needsHistory(parsed)) {
                const hit = await fromHistory(account, room, id, current, ctx?.channelId);
                if (!current())
                    return null;
                if (hit) {
                    out.time ||= Number(hit.createdAt) || 0;
                    const again = parse(account, room, hit);
                    if (!needsHistory(again))
                        parsed = again;
                    else {
                        parsed.images = [...parsed.images, ...again.images];
                        parsed.stickers = [...parsed.stickers, ...again.stickers];
                    }
                }
            }
            const forwarded = (message.elements || []).some((el) => el.type === 'forward' && el.children?.length);
            out.text = String(parsed.text || message.content || '')
                .trim()
                .slice(0, forwarded ? QUOTE_FORWARD_MAX_CHARS : 300);
            out.images = parsed.images;
            out.stickers = parsed.stickers;
            out.records = parsed.records.length;
            out.isBot = out.uid === String(selfId() || account.selfId);
            out.ok = true;
            out.at = Date.now();
        }
        catch (error) {
            log.debug(`引用消息没拉到（${id}）：`, error.message);
        }
        if (currentMedia()?.quotes !== quoteCache ||
            quoteCache.get(key)?.deleted ||
            !historyVisible(chatId, out.uid, out.time))
            return null;
        if (quoteCache.size >= QUOTE_CACHE_MAX)
            quoteCache.delete(quoteCache.keys().next().value);
        quoteCache.set(key, out);
        return out;
    }
    async function quoteImages(q, take = 2) {
        if (!q?.ok || take <= 0)
            return [];
        const segs = [...q.images, ...q.stickers].slice(0, take);
        if (!segs.length)
            return [];
        const got = await imagesOf({ stickers: [], images: segs });
        return got.map((x, i) => ({
            type: 'image',
            data: x.data,
            mediaType: x.mediaType,
            name: `quote-${q.uid || 'x'}-${i + 1}`,
        }));
    }
    function recall(chatId, messageId) {
        const quoteCache = currentMedia()?.quotes;
        if (!quoteCache)
            return;
        if (quoteCache.size >= QUOTE_CACHE_MAX)
            quoteCache.delete(quoteCache.keys().next().value);
        quoteCache.set(chatId + '|' + messageId, { deleted: true });
    }
    return { recall, info: quotedInfo, images: quoteImages };
}
