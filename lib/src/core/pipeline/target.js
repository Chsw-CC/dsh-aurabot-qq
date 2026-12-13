export function targetKey(target) {
    return JSON.stringify([target.platform, target.botId, target.type, target.id]);
}
export function assertTarget(target) {
    if (!target ||
        !['platform', 'botId', 'id'].every((key) => typeof target[key] === 'string' && target[key].trim()) ||
        !['private', 'group', 'channel'].includes(target.type))
        throw Error('发送目标需要平台、机器人实例、会话类型和原始 ID');
}
export function groupTarget(platform, botId, groupId) {
    return { platform, botId, type: 'group', id: String(groupId) };
}
export function privateTarget(platform, botId, userId) {
    return { platform, botId, type: 'private', id: String(userId) };
}
