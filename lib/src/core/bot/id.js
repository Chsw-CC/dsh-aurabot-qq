export const CHAT_ID = /^[\w.@:-]{1,64}$/;
export const isChatId = (value) => typeof value === 'string' && CHAT_ID.test(value);
export function chatId(value) {
    const id = String(value ?? '').trim();
    return CHAT_ID.test(id) ? id : '';
}
const channelPattern = /^[\p{L}\p{M}\p{N}_.@:#/!%+~-]{1,256}$/u;
export const isChannelId = (value) => typeof value === 'string' &&
    channelPattern.test(value) &&
    !Object.hasOwn(Object.prototype, value) &&
    !value.split('/').some((part) => part === '.' || part === '..');
export const channelIdList = (value) => {
    const rows = Array.isArray(value) ? value : String(value || '').split(/[\s,，;；]+/);
    return [...new Set(rows.map((id) => String(id ?? '').trim()).filter(isChannelId))];
};
export const chatIdList = (value) => [
    ...new Set((Array.isArray(value) ? value : String(value || '').split(/[\s,，;；]+/))
        .map(chatId)
        .filter(Boolean)),
];
