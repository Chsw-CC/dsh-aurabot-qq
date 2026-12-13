import { publicPluginSettings, restorePluginSettings, } from "./plugin-settings.js";
import { publicBotOverrides, restoreBotOverrides } from "./bot-overrides.js";
import { maskPools, restorePoolKeys } from "./state/key-pool.js";
import { normalize } from "./state/normalize.js";
import { allSecrets, getAt, parentOf } from "./state/secrets.js";
import { deepMerge, isObj } from "./state/shared.js";
export function publicConfig(cfg, schemas = new Map()) {
    const c = structuredClone(cfg);
    maskPools(c.voice?.keyPools);
    if (c.memory?.vector && cfg?.memory?.vector?.mode)
        c.memory.vector.mode = cfg.memory.vector.mode;
    c.ext = publicPluginSettings(c.ext || {}, schemas);
    c.botOverrides = publicBotOverrides(c.botOverrides, schemas);
    delete c.ownerAuthorization;
    for (const path of allSecrets()) {
        const p = parentOf(c, path, false);
        if (!p)
            continue;
        const k = path.at(-1);
        p[`${k}Set`] = Boolean(p[k]);
        p[k] = '';
    }
    for (const e of c.imageGen.fallbacks || []) {
        e.apiKeySet = Boolean(e.apiKey);
        e.apiKey = '';
    }
    return c;
}
export function mergeFromPanel(current, incoming, schemas = new Map()) {
    const next = deepMerge(current, incoming || {});
    restorePluginSettings(next.ext, current.ext, incoming?.ext, schemas);
    restoreBotOverrides(next, current, incoming?.botOverrides, schemas);
    const incomingVoice = isObj(incoming?.voice) ? incoming.voice : {};
    if (incomingVoice.keyPools) {
        next.voice.keyPools = { ...next.voice.keyPools };
        restorePoolKeys(next.voice.keyPools, current.voice?.keyPools, incomingVoice.keyPools);
    }
    const incomingVector = isObj(incoming?.memory) && isObj(incoming.memory.vector)
        ? incoming.memory.vector
        : {};
    const incomingMode = incomingVector.mode;
    const keepMode = incomingMode === 'local' || incomingMode === 'remote'
        ? incomingMode
        : current?.memory?.vector?.modeExplicit === true
            ? current.memory.vector.mode
            : '';
    if (next.memory?.vector && keepMode)
        next.memory.vector.mode = keepMode;
    const incomingEfforts = incoming?.chatEfforts;
    next.chatEfforts =
        incomingEfforts && typeof incomingEfforts === 'object' && Object.keys(incomingEfforts).length
            ? incomingEfforts
            : current.chatEfforts;
    for (const path of allSecrets()) {
        const v = getAt(incoming || {}, path);
        const p = parentOf(next, path, v !== undefined);
        if (!p)
            continue;
        const k = path.at(-1);
        if (v === null)
            p[k] = '';
        else if (v === undefined || v === '')
            p[k] = getAt(current, path) ?? '';
        delete p[`${k}Set`];
        delete p[`${k}Hint`];
    }
    const imageOrigin = (cfg) => {
        const target = cfg.provider === 'custom' ? cfg.custom?.url : cfg.baseUrl;
        try {
            return new URL(target).origin;
        }
        catch {
            return String(target || '');
        }
    };
    if (isObj(incoming?.imageGen) &&
        !incoming.imageGen.apiKey &&
        imageOrigin(next.imageGen) !== imageOrigin(current.imageGen))
        next.imageGen.apiKey = '';
    if (isObj(incoming?.imageGen) && Array.isArray(incoming.imageGen.fallbacks)) {
        const old = new Map((current.imageGen?.fallbacks || []).map((e) => [e.id, e]));
        next.imageGen.fallbacks = incoming.imageGen.fallbacks.map((e) => ({
            id: e?.id ?? '',
            provider: e?.provider ?? '',
            baseUrl: e?.baseUrl ?? '',
            model: e?.model ?? '',
            apiKey: e?.apiKey === null
                ? ''
                : e?.apiKey ||
                    (old.has(e?.id ?? '') && imageOrigin(old.get(e.id)) === imageOrigin(e)
                        ? old.get(e.id)?.apiKey
                        : '') ||
                    '',
        }));
    }
    next.bridge.token = current.bridge?.token || '';
    const incomingGroup = isObj(incoming?.group) ? incoming.group : {};
    if (isObj(incoming?.chatRooms))
        next.chatRooms = incoming.chatRooms;
    if (incomingGroup.overrides)
        next.group.overrides = incomingGroup.overrides;
    const incomingChatModels = isObj(incoming?.chatModels) ? incoming.chatModels : {};
    if (isObj(incomingChatModels.bots))
        next.chatModels.bots = incomingChatModels.bots;
    if (incomingChatModels.privates)
        next.chatModels.privates =
            incomingChatModels.privates;
    if (incomingChatModels.groups)
        next.chatModels.groups = incomingChatModels.groups;
    if (isObj(incoming?.allow))
        next.allow = { ...current.allow, ...incoming.allow };
    if (Array.isArray(incoming?.owners))
        next.owners = incoming.owners;
    if (isObj(incoming?.commands))
        next.commands = incoming.commands;
    if (isObj(incoming?.pluginFilters))
        next.pluginFilters = incoming.pluginFilters;
    return normalize(next);
}
