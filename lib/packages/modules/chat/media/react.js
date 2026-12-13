import { roomId } from "../../../../src/core/bot/room.js";
const REACT_POOL = ['呲牙', '偷笑', '调皮', '赞', '爱心', '笑哭', '捂脸', '玫瑰'];
export function createReact({ getConfig, log, botOf, faces, mood, }) {
    const reactStamps = new Map();
    async function maybeReact(msg) {
        try {
            const cfg = getConfig();
            if (cfg.enabled === false)
                return;
            if (cfg.stickers?.enabled === false || cfg.stickers?.react === false)
                return;
            const chance = cfg.stickers?.reactChance ?? 0;
            if (!(chance > 0) || !msg.messageId || msg.messageId === '0')
                return;
            const bot = botOf();
            if (!bot?.supports('reaction', msg.kind))
                return;
            if (bot.reactionFormat === 'qq-face' && msg.kind !== 'group')
                return;
            if (Math.random() >= chance * mood().sticker)
                return;
            const cap = cfg.stickers?.reactMaxPerHour ?? 10;
            const ts = Date.now();
            const recent = (reactStamps.get(msg.chatId) || []).filter((t) => ts - t < 3600_000);
            if (cap <= 0 || recent.length >= cap) {
                reactStamps.set(msg.chatId, recent);
                return;
            }
            const nativeQq = bot.reactionFormat === 'qq-face';
            const pool = nativeQq ? REACT_POOL : ['👍', '❤', '🔥', '🎉', '👏'];
            const name = pool[Math.floor(Math.random() * pool.length)];
            const id = nativeQq ? faces.idOf(name) : name;
            if (!id || (nativeQq && String(id).length > 3))
                return;
            const channelId = msg.channelId || msg.groupId || msg.userId || roomId(msg.chatId);
            await bot.createReaction(String(channelId), String(msg.messageId), String(id), msg.kind);
            recent.push(ts);
            reactStamps.set(msg.chatId, recent);
            log.info(`${msg.chatId}：给这条消息贴了个「${name}」（${id}）`);
        }
        catch (error) {
            log.debug?.('贴表情失败：', error?.message || error);
        }
    }
    return { maybeReact };
}
