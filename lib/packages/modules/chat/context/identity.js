import { roomOf } from "../../../../src/core/bot/room.js";
import { isOwnerOf } from "../../../../src/core/config/owners.js";
export function requestIdentity(cfg, senderIds, chatId) {
    const ids = senderIds.filter(Boolean).map(String);
    const room = roomOf(chatId);
    const ownerCount = room
        ? ids.filter((id) => isOwnerOf(cfg, id, room.platform, room.botId)).length
        : 0;
    const role = ids.length && ownerCount === ids.length ? 'owner' : 'guest';
    const label = role === 'owner' ? '管理者' : !ids.length ? '未确认' : ownerCount ? '多人混合' : '普通用户';
    return { role, note: '本轮来源：' + label + '。' };
}
