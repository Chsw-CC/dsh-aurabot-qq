export const REPLY_OPEN = '⟦REPLY⟧';
export const REPLY_CLOSE = '⟦/REPLY⟧';
const OPEN_RE = /(?:⟦|\[\[|【)\s*REPLY\s*(?:⟧|\]\]|】)/gi;
const CLOSE_RE = /(?:⟦|\[\[|【)\s*\/\s*REPLY\s*(?:⟧|\]\]|】)?|\/\s*REPLY\s*(?:⟧|\]\]|】)/gi;
export function markerInstruction() {
    return ('【输出格式｜必须遵守】你要发给对方的话，整段包进这两个标记里：' +
        `${REPLY_OPEN}<message>你要说的话</message>${REPLY_CLOSE}。` +
        '标记外面写的东西（思考、草稿、计划、英文备注）不会被发出去；' +
        '没有任何标记＝这条消息发不出去，会要求你重写一次。' +
        '标记内只写对方能看到的话，不要带标记本身以外的格式说明。');
}
export function extractMarkedReply(text) {
    const s = String(text || '');
    if (!s)
        return { found: false, text: '' };
    const opens = [...s.matchAll(OPEN_RE)];
    if (!opens.length)
        return { found: false, text: '' };
    const lastOpen = opens[opens.length - 1];
    const closes = [...s.matchAll(CLOSE_RE)].filter((m) => m.index > lastOpen.index);
    const body = closes.length
        ? s.slice(lastOpen.index + lastOpen[0].length, closes[0].index)
        : s.slice(lastOpen.index + lastOpen[0].length);
    return { found: true, text: body.trim() };
}
export function stripMarkers(text) {
    return String(text || '')
        .replace(OPEN_RE, '')
        .replace(CLOSE_RE, '')
        .trim();
}
export function markerApplies(cfg, chatId) {
    if (cfg?.chat?.replyMarker?.enabled !== true)
        return false;
    return !String(chatId || '').startsWith('system:');
}
