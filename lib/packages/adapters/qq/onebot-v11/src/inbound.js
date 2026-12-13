import { fromOneBot } from "./element.js";
export function isMessageEvent(event) {
    if (!event || typeof event !== 'object')
        return false;
    const value = event;
    return (value.post_type === 'message' &&
        value.user_id != null &&
        (value.message_type === 'private' || (value.message_type === 'group' && value.group_id != null)));
}
export function inboundOf(event) {
    const userId = String(event.user_id);
    const groupId = event.message_type === 'group' ? String(event.group_id) : undefined;
    return {
        type: event.message_type,
        userId,
        channelId: groupId ?? userId,
        guildId: groupId,
        userName: event.sender?.card || event.sender?.nickname || userId,
        messageId: event.message_id == null ? undefined : String(event.message_id),
        timestamp: event.time ? event.time * 1000 : undefined,
        elements: fromOneBot(event.message),
        raw: event,
    };
}
export function recalledMessage(event) {
    if (!event || typeof event !== 'object')
        return;
    const e = event;
    if (e.post_type !== 'notice' || e.message_id == null)
        return;
    const type = e.notice_type === 'group_recall'
        ? 'group'
        : e.notice_type === 'friend_recall'
            ? 'private'
            : undefined;
    if (!type)
        return;
    const channel = type === 'group' ? e.group_id : e.user_id;
    if (channel != null)
        return { type, channelId: String(channel), messageId: String(e.message_id) };
}
