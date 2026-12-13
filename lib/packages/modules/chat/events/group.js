import { acceptsInbound } from "../../../../src/chat/inbound/filter/global-access.js";
import { roomSettings, chatSettingsKey } from "../../../../src/chat/policy/room-settings.js";
import { roomKey } from "../../../../src/core/bot/room.js";
export function createGroupEvents(deps) {
    const pokeAt = new Map();
    const account = () => {
        const bot = deps.bot();
        return {
            platform: bot?.platform || '',
            id: bot?.id || '',
            selfId: String(bot?.selfId || deps.getSelfId() || ''),
        };
    };
    const chatOf = (ev) => {
        const self = account();
        return {
            kind: ev.type === 'private' ? 'private' : 'group',
            chatId: roomKey({ platform: self.platform, botId: self.id, type: ev.type, id: ev.channelId }),
            groupId: ev.type === 'private' ? '' : String(ev.channelId),
            userId: String(ev.userId),
            platform: self.platform,
            botId: self.id,
        };
    };
    async function onGroupFile(ev) {
        if (deps.isDisposed() || !ev.file?.name || ev.type === 'private')
            return;
        const chat = chatOf(ev);
        if (!acceptsInbound(deps.getConfig().inboundAccess, account(), {
            type: chat.kind,
            channelId: String(ev.channelId),
            userId: chat.userId,
        }))
            return;
        let nickname = chat.userId;
        try {
            nickname = (await deps.userName(chat.userId, chat.groupId)) || nickname;
        }
        catch (error) { }
        await deps.onMessage({
            authority: deps.authority?.(ev) ?? 0,
            bot: account(),
            type: ev.type,
            channelId: chat.groupId,
            userId: chat.userId,
            userName: nickname,
            messageId: '0',
            elements: [{ type: 'file', attrs: { ...ev.file } }],
        });
    }
    const recalled = new Set();
    async function onRecall(ev) {
        if (!ev.messageId || deps.isDisposed())
            return;
        const bot = account();
        const chat = chatOf(ev);
        const actor = String(ev.operatorId || ev.userId || '');
        if (!actor || actor === bot.selfId ||
            !acceptsInbound(deps.getConfig().inboundAccess, bot, {
                type: chat.kind, channelId: String(ev.channelId), userId: actor,
            }))
            return;
        const key = JSON.stringify([bot.selfId, chat.chatId, ev.messageId]);
        if (recalled.has(key))
            return;
        recalled.add(key);
        if (recalled.size > 512)
            recalled.delete(recalled.values().next().value);
        if (chat.kind !== 'private')
            return deps.recordNotice(ev);
        if (actor !== chat.userId)
            return;
        const target = { platform: bot.platform, botId: bot.id, type: 'private', id: chat.userId };
        return deps.onMessage({
            trigger: 'message-deleted', deletedId: String(ev.messageId),
            timestamp: ev.timestamp, bot, target, type: 'private',
            channelId: ev.channelId, userId: chat.userId, elements: [],
        });
    }
    async function onPoke(ev) {
        if (deps.isDisposed())
            return;
        const self = account().selfId;
        const chat = chatOf(ev);
        if (!acceptsInbound(deps.getConfig().inboundAccess, account(), {
            type: chat.kind,
            channelId: String(ev.channelId),
            userId: chat.userId,
        }))
            return;
        if (String(ev.targetId) !== self || chat.userId === self)
            return deps.recordNotice(ev);
        const target = {
            platform: account().platform,
            botId: account().id,
            type: ev.type,
            id: chat.kind === 'private' ? chat.userId : String(ev.channelId),
        };
        if (roomSettings(deps.getConfig(), chatSettingsKey(target)).chat?.triggers?.poke !== true)
            return deps.recordNotice(ev);
        if (deps.hooks?.poke) {
            try {
                if (await deps.hooks.poke({ ...ev, chatId: chat.chatId }))
                    return;
            }
            catch (error) { }
        }
        if (deps.isDisposed())
            return;
        if (chat.groupId && deps.groupResponseMode(deps.getConfig(), chat.groupId, chat) !== 'chat')
            return deps.recordNotice(ev);
        const poker = chat.userId;
        if (!poker || poker === self)
            return;
        if (Date.now() - (pokeAt.get(chat.chatId) || 0) < 20_000)
            return deps.recordNotice(ev);
        pokeAt.set(chat.chatId, Date.now());
        let nickname = poker;
        try {
            nickname = (await deps.userName(poker, chat.groupId)) || poker;
        }
        catch (error) { }
        if (deps.isDisposed())
            return;
        deps.log.info(`${chat.chatId}：${nickname} 戳了戳她`);
        await deps.onMessage({
            trigger: 'poke',
            pokeTarget: self,
            timestamp: ev.timestamp,
            authority: deps.authority?.(ev) ?? 0,
            target,
            bot: account(),
            type: ev.type,
            channelId: ev.channelId,
            userId: poker,
            userName: nickname,
            messageId: '',
            elements: [
                { type: 'at', attrs: { id: self } },
                {
                    type: 'text',
                    attrs: { content: ev.value ? ' [' + ev.value + '（这是戳一戳的动作）]' : ' [戳了戳你]' },
                },
            ],
        });
    }
    return { onGroupFile, onPoke, onRecall };
}
