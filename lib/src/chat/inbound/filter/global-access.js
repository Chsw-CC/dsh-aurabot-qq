import { isSandboxAccount } from "../../../core/config/owners.js";
export const defaultInboundAccess = {
    allBots: [],
    limitGroups: true,
    limitPrivate: true,
    blacklistEnabled: false,
    blockedGroups: [],
    groups: [],
    privateUsers: [],
    blockedUsers: [],
};
function identifier(value) {
    return (typeof value === 'string' &&
        Boolean(value.trim()) &&
        value === value.trim() &&
        value.length <= 256 &&
        !/[\p{Cc}]/u.test(value));
}
export function isChannelPrefixRule(value) {
    return identifier(value) && value.indexOf('*') === value.length - 1;
}
export function validInboundAccess(value) {
    if (!value || typeof value !== 'object')
        return false;
    const gate = value;
    return ((gate.allBots === undefined ||
        (Array.isArray(gate.allBots) &&
            gate.allBots.every((row) => row && identifier(row.platform) && row.platform !== '*' && identifier(row.botId)) &&
            new Set(gate.allBots.map((row) => JSON.stringify([row.platform, row.botId]))).size ===
                gate.allBots.length)) &&
        (gate.blacklistEnabled === undefined || typeof gate.blacklistEnabled === 'boolean') &&
        typeof gate.limitGroups === 'boolean' &&
        typeof gate.limitPrivate === 'boolean' &&
        (gate.platformLimits === undefined ||
            (Array.isArray(gate.platformLimits) &&
                gate.platformLimits.every((row) => row &&
                    identifier(row.platform) &&
                    row.platform !== '*' &&
                    (row.blacklistEnabled === undefined || typeof row.blacklistEnabled === 'boolean') &&
                    typeof row.limitGroups === 'boolean' &&
                    typeof row.limitPrivate === 'boolean') &&
                new Set(gate.platformLimits.map((r) => r.platform)).size === gate.platformLimits.length)) &&
        [
            gate.groups,
            gate.privateUsers,
            gate.blockedUsers,
            gate.blockedGroups === undefined ? [] : gate.blockedGroups,
        ].every((list) => Array.isArray(list) &&
            list.every((rule) => rule &&
                identifier(rule.platform) &&
                identifier(rule.id) &&
                (rule.enforced === undefined ||
                    (rule.enforced === true &&
                        !!rule.botId &&
                        (list === gate.blockedUsers || list === gate.blockedGroups))) &&
                (rule.channels === undefined ||
                    (list === gate.blockedUsers &&
                        (rule.channels === '*' ||
                            (Array.isArray(rule.channels) &&
                                rule.channels.length &&
                                rule.channels.every(identifier))))) &&
                (rule.botId === undefined || (rule.platform !== '*' && identifier(rule.botId))))));
}
export function acceptsInbound(gate, bot, message) {
    return listMembership(gate ?? defaultInboundAccess, bot, message) === 'whitelisted';
}
export function listMembership(gate, bot, message, includeWholeBot = true) {
    if (!gate)
        return 'ordinary';
    const local = gate.platformLimits?.find((r) => r.platform === bot.platform);
    const inScope = (rule) => (rule.platform === '*' || rule.platform === bot.platform) &&
        (!rule.botId || rule.botId === bot.id) &&
        (rule.channels === undefined ||
            (message.type !== 'private' &&
                (rule.channels === '*' || rule.channels.includes(message.channelId))));
    const blocked = (list, id) => list.some((rule) => rule.id === id &&
        inScope(rule) &&
        (rule.enforced || gate.blacklistEnabled || local?.blacklistEnabled));
    if (blocked(gate.blockedUsers, message.userId) ||
        (message.type !== 'private' && blocked(gate.blockedGroups ?? [], message.channelId)))
        return 'blacklisted';
    if (includeWholeBot && isSandboxAccount(bot.platform, bot.id))
        return 'whitelisted';
    if (includeWholeBot &&
        gate.allBots?.some((row) => row.platform === bot.platform && row.botId === bot.id))
        return 'whitelisted';
    const listedHere = message.type === 'private'
        ? gate.privateUsers.some((rule) => inScope(rule) && rule.id === message.userId)
        : gate.groups.some((rule) => inScope(rule) &&
            (rule.id === message.channelId ||
                ((message.type === 'group' || message.type === 'channel') &&
                    !!message.channelId &&
                    isChannelPrefixRule(rule.id) &&
                    message.channelId.startsWith(rule.id.slice(0, -1)))));
    return listedHere ? 'whitelisted' : 'ordinary';
}
export function allowNewOwnerChats(gate, owners, previous = []) {
    const key = (platform, botId, id) => JSON.stringify([platform, botId || '', id]);
    const keys = new Set([
        ...gate.privateUsers.map((row) => key(row.platform, row.botId, row.id)),
        ...previous
            .filter((row) => row.role !== 4)
            .map((row) => key(row.platform, row.botId, row.userId)),
    ]);
    const privateUsers = [...gate.privateUsers];
    for (const { platform, botId, userId, role } of owners) {
        if (role === 4)
            continue;
        const scope = key(platform, botId, userId);
        if (keys.has(scope))
            continue;
        privateUsers.push({ platform, ...(botId && { botId }), id: userId });
        keys.add(scope);
    }
    return { ...gate, privateUsers };
}
