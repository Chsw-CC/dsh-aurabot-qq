import { roomOf } from "../core/bot/room.js";
export function chatMessageOrigin(chatId, messageId, direction, selfId) {
    if (typeof messageId !== 'string' && !Number.isSafeInteger(messageId))
        return null;
    const id = String(messageId);
    if (!id || id.length > 200 || id === '0')
        return null;
    const room = roomOf(chatId);
    if (!room)
        return null;
    const chat = String(chatId);
    return {
        originId: JSON.stringify([direction, chat, String(selfId || ''), id]),
        chatId: chat,
        platform: room.platform,
        messageId: id,
    };
}
export function confirmedChatDelivery(chatId, messageId, selfId) {
    const origin = chatMessageOrigin(chatId, messageId, 'out', selfId);
    return origin ? Object.freeze({ ...origin, status: 'confirmed', at: Date.now() }) : null;
}
