import { FACT_TIERS, DEFAULT_TIER_DAYS } from "../../../../../src/persona/memory-tiers.js";
import { roomOf } from "../../../../../src/core/bot/room.js";
export { FACT_TIERS };
export const isFactTier = (tier) => FACT_TIERS.some((t) => t.id === tier);
export const isPermanentTier = (tier) => tier === 0 || tier === 'core';
export const followUpTier = (tier) => FACT_TIERS.some((t) => t.id === tier && t.followUp);
export const tierDays = (tier, configured = {}) => isFactTier(tier) && tier !== 0 ? (configured[tier] ?? DEFAULT_TIER_DAYS[tier]) : null;
export const factTiers = (configured = {}) => FACT_TIERS.map((t) => ({ id: t.id, label: t.label, days: tierDays(t.id, configured) }));
export function strongerTier(previous, next, configured = {}) {
    if (!isFactTier(next))
        return previous;
    if (isPermanentTier(previous))
        return previous;
    if (!isFactTier(previous) || next === 0)
        return next;
    return tierDays(next, configured) > tierDays(previous, configured) ? next : previous;
}
export function memoryPlatforms(item) {
    const via = Array.isArray(item.via) ? item.via : item.via ? [item.via] : [];
    const platforms = [
        ...new Set([item.meta?.platform, ...via]
            .filter((v) => typeof v === 'string' && v.trim())
            .map((v) => v.trim())),
    ];
    return platforms.length ? platforms : [roomOf(item.chatId)?.platform || 'unknown'];
}
