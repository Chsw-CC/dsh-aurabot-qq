import { oneBotAccountId, oneBotModule } from "./state/onebot.js";
import { isObj } from "./state/shared.js";
import { roomKey, roomOf } from "../bot/room.js";
const identifier = (value) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
function readOwners(value) {
    const seen = new Set();
    const rows = [];
    for (const row of Array.isArray(value) ? value : []) {
        if (!isObj(row))
            continue;
        const platform = typeof row.platform === 'string' ? row.platform.trim() : '';
        const userId = identifier(row.userId);
        const botId = identifier(row.botId);
        if (!platform || !userId || (row.botId != null && row.botId !== '' && !botId))
            continue;
        const key = JSON.stringify([platform, userId, botId]);
        if (seen.has(key))
            continue;
        seen.add(key);
        const note = typeof row.note === 'string' ? row.note.trim() : '';
        const first = !rows.some((other) => other.platform === platform && other.botId === (botId || undefined));
        const role = row.role === 4 || row.role === 5 ? row.role : first ? 5 : 4;
        rows.push({ platform, userId, role, ...(botId && { botId }), ...(note && { note }) });
    }
    return rows;
}
export function ownersOf(input) {
    return readOwners(input.owners);
}
export function accountOwners(cfg, platform, botId) {
    const owners = (cfg.owners ?? []).filter((row) => row.platform === platform);
    if (!owners.some((row) => !row.botId))
        return owners.filter((row) => row.botId === botId);
    const legacy = cfg.modules?.[oneBotModule]?.legacyOneBotInstances;
    const managed = Object.values(cfg.modules ?? {}).some((module) => module.instanceBotIds?.some((id) => oneBotAccountId(id, legacy) === botId));
    return owners.filter((row) => row.botId === botId || (!managed && !row.botId));
}
export function isOwnerOf(cfg, source, platform, botId) {
    const session = source && typeof source === 'object' ? source : undefined;
    const origin = session?.platform ?? platform;
    const user = identifier(session?.userId ?? source);
    const bot = session?.bot?.id ?? botId;
    if (!origin || !user)
        return false;
    return Boolean((user === 'admin' && bot && sandboxAccount(origin, bot)) ||
        accountOwners(cfg, origin, bot).some((row) => row.userId === user && (row.role ?? 5) === 5));
}
let ownerBots = () => [];
let sandboxAccount = () => false;
export const isSandboxAccount = (platform, botId) => sandboxAccount(platform, botId);
export function setOwnerBots(list, sandbox = (_platform, _id) => false) {
    ownerBots = list;
    sandboxAccount = sandbox;
    return () => {
        if (ownerBots === list) {
            ownerBots = () => [];
            sandboxAccount = () => false;
        }
    };
}
function botFor(owner) {
    if (owner.botId)
        return owner.botId;
    const bots = ownerBots().filter((bot) => bot.platform === owner.platform);
    return (bots.find((bot) => bot.status === 'online') ?? bots[0])?.id ?? '';
}
export function primaryOwner(cfg) {
    const live = ownerBots();
    return (cfg.owners?.find((row) => (row.role ?? 5) === 5 &&
        live.some((bot) => bot.platform === row.platform && (!row.botId || bot.id === row.botId))) ?? cfg.owners?.find((row) => (row.role ?? 5) === 5));
}
export function ownerId(cfg) {
    return primaryOwner(cfg)?.userId ?? '';
}
export function ownerRoom(cfg) {
    const owner = primaryOwner(cfg);
    const botId = owner && botFor(owner);
    return botId
        ? roomKey({ platform: owner.platform, botId, type: 'private', id: owner.userId })
        : '';
}
export function mainRoom(cfg, type, id) {
    const owner = primaryOwner(cfg);
    const botId = owner && botFor(owner);
    return botId && id ? roomKey({ platform: owner.platform, botId, type, id: String(id) }) : '';
}
export const personRoom = (cfg, userId) => mainRoom(cfg, 'private', userId);
export function isOwnerRoom(cfg, key) {
    const room = roomOf(key);
    return room?.kind === 'private' && isOwnerOf(cfg, room.id, room.platform, room.botId);
}
export function ownersForRoom(cfg, key) {
    const room = roomOf(key);
    return room ? ownersOn(cfg, room.platform, room.botId) : [];
}
export function ownersOn(cfg, platform, botId) {
    return (cfg.owners ?? [])
        .filter((row) => (row.role ?? 5) === 5 && row.platform === platform && (!row.botId || row.botId === botId))
        .map((row) => row.userId);
}
