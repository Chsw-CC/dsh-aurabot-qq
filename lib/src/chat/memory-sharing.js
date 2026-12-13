import { roomOf } from "../core/bot/room.js";
import { isOwnerRoom } from "../core/config/owners.js";
import { listMembership } from "./inbound/filter/global-access.js";
export function authorizedGroup(cfg, platform, botId, channelId) {
    const selected = cfg.memory?.sharedGroups ?? cfg.group?.ownerBrief?.groups;
    return ((!selected?.length || selected.includes(channelId)) &&
        listMembership(cfg.inboundAccess, { platform, id: botId }, { type: 'group', channelId, userId: '' }) === 'whitelisted');
}
export function sharingMode(cfg) {
    return cfg.memory?.sharing ?? (cfg.group?.ownerBrief?.enabled === false ? 'off' : 'groups');
}
export function receivesGroupMemory(cfg, chatId) {
    const room = roomOf(chatId);
    const mode = sharingMode(cfg);
    if (!room || mode === 'off' || cfg.debug || cfg.memory?.enabled === false)
        return false;
    if (room.kind === 'private')
        return isOwnerRoom(cfg, chatId);
    return mode === 'groups' && authorizedGroup(cfg, room.platform, room.botId, room.id);
}
