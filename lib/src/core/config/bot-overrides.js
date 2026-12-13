import { botKey } from "../bot/instance/registry.js";
import { roomOf } from "../bot/room.js";
import { sectionsByPlugin } from "./plugin-sections.js";
import { instanceSettings, mergePluginSettings } from "./plugin-settings.js";
import { maskPools, restorePoolKeys } from "./state/key-pool.js";
import { allSecrets, getAt, parentOf } from "./state/secrets.js";
import { isObj } from "./state/shared.js";
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function botOverrideKey(platform, botId) {
    return botKey(platform, botId);
}
export function parseBotOverrideKey(key) {
    if (typeof key !== 'string' || !key.startsWith('['))
        return null;
    try {
        const parsed = JSON.parse(key);
        if (Array.isArray(parsed) &&
            parsed.length === 2 &&
            typeof parsed[0] === 'string' &&
            typeof parsed[1] === 'string') {
            const [platform, botId] = parsed;
            if (platform && botId)
                return { platform, botId };
        }
    }
    catch {
        return null;
    }
    return null;
}
export function resolveBotRef(bot) {
    if (!bot)
        return null;
    if (typeof bot === 'string') {
        const parsed = parseBotOverrideKey(bot);
        if (parsed)
            return { ...parsed, key: botKey(parsed.platform, parsed.botId) };
        const room = roomOf(bot);
        if (room?.platform && room.botId) {
            return { platform: room.platform, botId: room.botId, key: botKey(room.platform, room.botId) };
        }
        return null;
    }
    if (typeof bot !== 'object')
        return null;
    if (bot.bot && typeof bot.bot === 'object') {
        const nested = resolveBotRef(bot.bot);
        if (nested)
            return { ...nested, adapterInstance: nested.adapterInstance || bot.adapterInstance };
    }
    if (bot.session && typeof bot.session === 'object') {
        const nested = resolveBotRef(bot.session);
        if (nested)
            return { ...nested, adapterInstance: nested.adapterInstance || bot.adapterInstance };
    }
    if (bot.target && typeof bot.target === 'object') {
        const nested = resolveBotRef(bot.target);
        if (nested)
            return { ...nested, adapterInstance: bot.adapterInstance };
    }
    const platform = typeof bot.platform === 'string' ? bot.platform.trim() : '';
    const botId = typeof bot.botId === 'string' && bot.botId.trim()
        ? bot.botId.trim()
        : typeof bot.id === 'string' && bot.id.trim()
            ? bot.id.trim()
            : typeof bot.selfId === 'string' && bot.selfId.trim()
                ? bot.selfId.trim()
                : '';
    if (platform && botId) {
        return {
            platform,
            botId,
            key: botKey(platform, botId),
            ...(typeof bot.adapterInstance === 'string' && bot.adapterInstance.trim()
                ? { adapterInstance: bot.adapterInstance.trim() }
                : {}),
        };
    }
    if (typeof bot.chatId === 'string')
        return resolveBotRef(bot.chatId);
    if (bot.chat && typeof bot.chat.chatId === 'string')
        return resolveBotRef(bot.chat.chatId);
    return null;
}
export function normalizeBotOverrides(raw) {
    const out = {};
    if (!isObj(raw))
        return out;
    for (const [pluginId, rawPlugin] of Object.entries(raw)) {
        if (!pluginId || FORBIDDEN_KEYS.has(pluginId) || !isObj(rawPlugin))
            continue;
        const pluginMap = {};
        for (const [rawKey, rawEntry] of Object.entries(rawPlugin)) {
            if (!rawKey || FORBIDDEN_KEYS.has(rawKey) || !isObj(rawEntry))
                continue;
            const parsed = parseBotOverrideKey(rawKey);
            const platform = typeof rawEntry.platform === 'string' && rawEntry.platform.trim()
                ? rawEntry.platform.trim()
                : parsed?.platform || '';
            const botId = typeof rawEntry.botId === 'string' && rawEntry.botId.trim()
                ? rawEntry.botId.trim()
                : parsed?.botId || '';
            const adapterInstance = typeof rawEntry.adapterInstance === 'string' && rawEntry.adapterInstance.trim()
                ? rawEntry.adapterInstance.trim()
                : '';
            const config = isObj(rawEntry.config) ? structuredClone(rawEntry.config) : null;
            if (!config || !Object.keys(config).length)
                continue;
            const canonicalKey = platform && botId ? botKey(platform, botId) : rawKey;
            if (FORBIDDEN_KEYS.has(canonicalKey))
                continue;
            pluginMap[canonicalKey] = {
                ...(adapterInstance ? { adapterInstance } : {}),
                ...(platform ? { platform } : {}),
                ...(botId ? { botId } : {}),
                config,
            };
        }
        if (Object.keys(pluginMap).length)
            out[pluginId] = pluginMap;
    }
    return out;
}
export function pluginDefaultConfig(cfg, pluginId, options) {
    const sections = sectionsByPlugin[pluginId];
    if (sections?.length === 1) {
        const section = cfg?.[sections[0]];
        return isObj(section) ? structuredClone(section) : {};
    }
    if (sections && sections.length > 1) {
        const grouped = {};
        for (const key of sections) {
            if (Object.hasOwn(cfg || {}, key))
                grouped[key] = structuredClone(cfg[key]);
        }
        return grouped;
    }
    const fields = options?.fields ?? [];
    const defaults = options?.defaults ?? {};
    const extRaw = isObj(cfg?.ext?.[pluginId]) ? cfg.ext[pluginId] : {};
    return mergePluginSettings(defaults, instanceSettings(extRaw, fields), fields);
}
export function findBotOverrideEntry(cfg, pluginId, ref) {
    const pluginMap = cfg?.botOverrides?.[pluginId];
    if (!isObj(pluginMap))
        return undefined;
    const direct = pluginMap[ref.key];
    if (direct && isObj(direct.config))
        return direct;
    if (ref.adapterInstance) {
        let fallback;
        for (const entry of Object.values(pluginMap)) {
            if (!isObj(entry) ||
                !isObj(entry.config) ||
                entry.adapterInstance !== ref.adapterInstance ||
                (entry.platform && entry.platform !== ref.platform))
                continue;
            if (!entry.botId || entry.botId === entry.adapterInstance) {
                return entry;
            }
            if (!fallback)
                fallback = entry;
        }
        if (fallback)
            return fallback;
    }
    return undefined;
}
export function configForBot(cfg, pluginId, bot, options) {
    const base = pluginDefaultConfig(cfg, pluginId, options);
    const ref = resolveBotRef(bot);
    if (!ref)
        return structuredClone(base);
    const entry = findBotOverrideEntry(cfg, pluginId, ref);
    if (!entry || !isObj(entry.config))
        return structuredClone(base);
    const fields = options?.fields ?? [];
    return structuredClone(mergePluginSettings(base, entry.config, fields));
}
function secretPathsForPlugin(pluginId) {
    const sections = sectionsByPlugin[pluginId];
    if (!sections?.length)
        return [];
    const single = sections.length === 1 ? sections[0] : '';
    const paths = [];
    for (const path of allSecrets()) {
        if (!sections.includes(path[0]))
            continue;
        paths.push(single ? path.slice(1) : [...path]);
    }
    return paths;
}
function maskEntryConfig(pluginId, config, schemas) {
    const masked = structuredClone(config);
    const fields = schemas.get(pluginId);
    if (fields) {
        for (const { key, type } of fields) {
            if (type !== 'password' || !Object.hasOwn(masked, key))
                continue;
            masked[key + 'Set'] = Boolean(masked[key]);
            masked[key] = '';
        }
    }
    if (pluginId === 'voice' && isObj(masked.keyPools)) {
        maskPools(masked.keyPools);
    }
    for (const path of secretPathsForPlugin(pluginId)) {
        const parent = parentOf(masked, path, false);
        if (!parent)
            continue;
        const key = path.at(-1);
        if (!Object.hasOwn(parent, key))
            continue;
        parent[`${key}Set`] = Boolean(parent[key]);
        parent[key] = '';
    }
    return masked;
}
export function publicBotOverrides(botOverrides, schemas = new Map()) {
    const result = {};
    if (!isObj(botOverrides))
        return result;
    for (const [pluginId, pluginMap] of Object.entries(botOverrides)) {
        if (!isObj(pluginMap))
            continue;
        const entries = {};
        for (const [key, entry] of Object.entries(pluginMap)) {
            if (!isObj(entry) || !isObj(entry.config))
                continue;
            entries[key] = {
                ...(entry.adapterInstance ? { adapterInstance: entry.adapterInstance } : {}),
                ...(entry.platform ? { platform: entry.platform } : {}),
                ...(entry.botId ? { botId: entry.botId } : {}),
                config: maskEntryConfig(pluginId, entry.config, schemas),
            };
        }
        if (Object.keys(entries).length)
            result[pluginId] = entries;
    }
    return result;
}
function restoreEntryConfig(pluginId, incomingConfig, previousConfig, schemas) {
    const nextConfig = structuredClone(incomingConfig);
    const fields = schemas.get(pluginId);
    if (fields) {
        for (const { key, type } of fields) {
            if (type !== 'password')
                continue;
            const val = nextConfig[key];
            if (val === null)
                nextConfig[key] = '';
            else if (val === '' || val === undefined) {
                if (Object.hasOwn(previousConfig, key))
                    nextConfig[key] = previousConfig[key];
                else
                    delete nextConfig[key];
            }
            delete nextConfig[key + 'Set'];
        }
    }
    if (pluginId === 'voice' && isObj(incomingConfig.keyPools)) {
        nextConfig.keyPools = structuredClone(incomingConfig.keyPools);
        restorePoolKeys(nextConfig.keyPools, isObj(previousConfig.keyPools) ? previousConfig.keyPools : undefined, incomingConfig.keyPools);
    }
    for (const path of secretPathsForPlugin(pluginId)) {
        const val = getAt(incomingConfig, path);
        const parent = parentOf(nextConfig, path, val !== undefined);
        if (!parent)
            continue;
        const key = path.at(-1);
        if (val === null)
            parent[key] = '';
        else if (val === '' || val === undefined) {
            const oldVal = getAt(previousConfig, path);
            if (oldVal !== undefined)
                parent[key] = oldVal;
            else
                delete parent[key];
        }
        delete parent[`${key}Set`];
        delete parent[`${key}Hint`];
    }
    return nextConfig;
}
export function restoreBotOverrides(next, previous, incoming, schemas = new Map()) {
    const base = normalizeBotOverrides(previous?.botOverrides);
    if (!isObj(incoming)) {
        next.botOverrides = base;
        return;
    }
    const merged = structuredClone(base);
    for (const [pluginId, rawPlugin] of Object.entries(incoming)) {
        if (!pluginId || FORBIDDEN_KEYS.has(pluginId))
            continue;
        if (rawPlugin === null) {
            delete merged[pluginId];
            continue;
        }
        if (!isObj(rawPlugin))
            continue;
        const prevPlugin = base[pluginId] ?? {};
        const nextPlugin = {};
        for (const [rawKey, rawEntry] of Object.entries(rawPlugin)) {
            if (!rawKey || FORBIDDEN_KEYS.has(rawKey) || rawEntry === null || !isObj(rawEntry))
                continue;
            if (!isObj(rawEntry.config) || !Object.keys(rawEntry.config).length)
                continue;
            const parsed = parseBotOverrideKey(rawKey);
            const platform = typeof rawEntry.platform === 'string' && rawEntry.platform.trim()
                ? rawEntry.platform.trim()
                : parsed?.platform || '';
            const botId = typeof rawEntry.botId === 'string' && rawEntry.botId.trim()
                ? rawEntry.botId.trim()
                : parsed?.botId || '';
            const canonicalKey = platform && botId ? botKey(platform, botId) : rawKey;
            const prevEntry = prevPlugin[canonicalKey] ?? prevPlugin[rawKey];
            const restored = restoreEntryConfig(pluginId, rawEntry.config, isObj(prevEntry?.config) ? prevEntry.config : {}, schemas);
            if (!Object.keys(restored).length)
                continue;
            const adapterInstance = typeof rawEntry.adapterInstance === 'string' && rawEntry.adapterInstance.trim()
                ? rawEntry.adapterInstance.trim()
                : prevEntry?.adapterInstance;
            nextPlugin[canonicalKey] = {
                ...(adapterInstance ? { adapterInstance } : {}),
                ...(platform ? { platform } : {}),
                ...(botId ? { botId } : {}),
                config: restored,
            };
        }
        if (Object.keys(nextPlugin).length)
            merged[pluginId] = nextPlugin;
        else
            delete merged[pluginId];
    }
    next.botOverrides = merged;
}
export function pruneBotOverridesForAdapter(botOverrides, matcher) {
    const out = {};
    if (!isObj(botOverrides))
        return out;
    for (const [pluginId, pluginMap] of Object.entries(botOverrides)) {
        if (!isObj(pluginMap))
            continue;
        const kept = {};
        for (const [key, entry] of Object.entries(pluginMap)) {
            if (!isObj(entry))
                continue;
            const parsed = parseBotOverrideKey(key);
            const platform = entry.platform || parsed?.platform || '';
            const botId = entry.botId || parsed?.botId || '';
            const hitInstance = Boolean(matcher.adapterInstance && entry.adapterInstance === matcher.adapterInstance);
            const hitScope = Boolean(matcher.matchesScope && platform && matcher.matchesScope({ platform, botId }));
            if (hitInstance || hitScope)
                continue;
            kept[key] = structuredClone(entry);
        }
        if (Object.keys(kept).length)
            out[pluginId] = kept;
    }
    return out;
}
