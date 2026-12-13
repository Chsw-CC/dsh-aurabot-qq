import { sandboxAdapterId } from "../../bot/sandbox.js";
import { isObj } from "./shared.js";
export function migrateSandbox(config) {
    const modules = isObj(config.modules) ? config.modules : {};
    const ext = isObj(config.ext) ? config.ext : {};
    const legacy = Object.hasOwn(modules, 'sandbox') || Object.hasOwn(ext, 'sandbox');
    const access = isObj(config.inboundAccess) ? config.inboundAccess : undefined;
    const bots = Array.isArray(access?.allBots) ? access.allBots : [];
    const explicitNew = Object.hasOwn(modules, sandboxAdapterId) || Object.hasOwn(ext, sandboxAdapterId);
    const withoutDefault = legacy || !explicitNew
        ? bots.filter((row) => !(row?.platform === 'sandbox' && row?.botId === 'sandbox-bot'))
        : bots;
    if (!legacy && withoutDefault.length === bots.length)
        return false;
    if (withoutDefault.length !== bots.length)
        config.inboundAccess = { ...access, allBots: withoutDefault };
    const rename = (parts) => {
        const { sandbox: previous, ...rest } = parts;
        if (isObj(previous))
            rest[sandboxAdapterId] = {
                ...previous,
                ...(isObj(rest[sandboxAdapterId]) ? rest[sandboxAdapterId] : {}),
            };
        return rest;
    };
    config.ext = rename(ext);
    const next = rename(modules);
    const state = next[sandboxAdapterId];
    if (isObj(state) && state.removed === true) {
        const current = modules[sandboxAdapterId];
        const { removed, ...settings } = state;
        next[sandboxAdapterId] = {
            ...settings,
            enabled: isObj(current) && typeof current.enabled === 'boolean' ? current.enabled : false,
        };
    }
    next[sandboxAdapterId] ??= { enabled: true };
    config.modules = next;
    return true;
}
