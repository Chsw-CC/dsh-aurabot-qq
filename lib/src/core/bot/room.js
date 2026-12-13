const PATTERN = /^(group|private|channel):([^#]+)#([^/]+)\/(.+)$/;
export function roomKey(target) {
    return `${target.type}:${encodeURIComponent(String(target.id))}#${target.platform}/${target.botId}`;
}
export function roomOf(key) {
    const match = PATTERN.exec(String(key ?? ''));
    if (!match)
        return null;
    const [, kind, raw, platform, botId] = match;
    try {
        return { kind: kind, id: decodeURIComponent(raw), platform, botId };
    }
    catch {
        return null;
    }
}
export const roomId = (key) => roomOf(key)?.id ?? '';
export const isGroupRoom = (key) => roomOf(key)?.kind === 'group';
export function isSharedRoom(key) {
    const kind = roomOf(key)?.kind;
    return kind === 'group' || kind === 'channel';
}
export const sharedRoomId = (key) => (isSharedRoom(key) ? roomId(key) : '');
export const isPrivateRoom = (key) => roomOf(key)?.kind === 'private';
export const groupOf = (key) => (isGroupRoom(key) ? roomId(key) : '');
export const userOf = (key) => (isPrivateRoom(key) ? roomId(key) : '');
export function targetOfRoom(key) {
    const room = roomOf(key);
    return room ? { platform: room.platform, botId: room.botId, type: room.kind, id: room.id } : null;
}
export function targetForAccount(key, bot) {
    const target = targetOfRoom(key);
    return target && bot && target.platform === bot.platform && target.botId === bot.id
        ? target
        : undefined;
}
export function scopeOfRoom(key) {
    const room = roomOf(key);
    return room ? { platform: room.platform, botId: room.botId } : null;
}
export function sameRoomAccount(left, right) {
    const a = roomOf(left);
    const b = roomOf(right);
    return Boolean(a && b && a.platform === b.platform && a.botId === b.botId);
}
export function sameRoomKind(key, kind, id) {
    const room = roomOf(key);
    return Boolean(room && room.kind === kind && room.id === String(id));
}
