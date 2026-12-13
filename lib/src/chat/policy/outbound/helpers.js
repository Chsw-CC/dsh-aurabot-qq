import { isOwnerRoom, ownersOf } from "../../../core/config/owners.js";
import { roomOf } from "../../../core/bot/room.js";
import { CAUSES, DEFAULT_TIER, TIERS } from "./constants.js";
export function resolveConfig(getConfig) {
    try {
        if (typeof getConfig === 'function')
            return getConfig() || {};
        return getConfig || {};
    }
    catch {
        return {};
    }
}
export function readTier(cfg) {
    const c = cfg || {};
    const raw = (c.outboundPolicy && c.outboundPolicy.tier) ??
        (c.ext && c.ext.outboundPolicy && c.ext.outboundPolicy.tier);
    const tier = String(raw ?? DEFAULT_TIER)
        .trim()
        .toLowerCase();
    return TIERS.includes(tier) ? tier : DEFAULT_TIER;
}
export function ownerSignature(cfg) {
    return JSON.stringify(ownersOf(cfg || {})
        .map((row) => JSON.stringify([row.platform, row.botId ?? '', row.userId]))
        .sort());
}
export function normalizeTarget(to) {
    if (to === null || to === undefined)
        return '';
    const s = String(to).trim();
    const m = /^(private|group|channel)\s*:\s*([^#]*?)\s*(#.*)?$/i.exec(s);
    return m ? `${m[1].toLowerCase()}:${m[2]}${m[3] ?? ''}` : s;
}
export const channelOf = (to) => roomOf(normalizeTarget(to))?.platform ?? '';
export function idempotentKey(moduleId, itemId, to, channel) {
    return [moduleId, itemId, to, channel].map((x) => String(x ?? '')).join('|');
}
export function textBytes(text) {
    if (text === null || text === undefined)
        return 0;
    return Buffer.byteLength(String(text), 'utf8');
}
let seq = 0;
export function makeId(prefix, at) {
    seq = (seq + 1) % 1e9;
    const stamp = Number.isFinite(at) ? Math.floor(at) : Date.now();
    return `${prefix}_${stamp.toString(36)}_${seq.toString(36)}`;
}
export function normalizeCause(cause) {
    if (!cause || typeof cause !== 'object')
        return { kind: 'background', raw: null };
    const source = cause;
    const kindRaw = typeof source.kind === 'string' ? source.kind.trim().toLowerCase() : '';
    const kind = CAUSES.includes(kindRaw) ? kindRaw : 'background';
    return { kind, raw: cause };
}
export function isGovernedTarget(to, cfg) {
    return isOwnerRoom(cfg || {}, normalizeTarget(to));
}
