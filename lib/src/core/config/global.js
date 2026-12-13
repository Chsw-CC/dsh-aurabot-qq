import { normalizePermissions } from "./permissions.js";
export const GLOBAL_CONFIG_DEFAULTS = {
    permissions: normalizePermissions(),
    delegatedFiles: [],
    commandPrefixes: [null, '/'],
    middlewareAfterCommand: false,
    owners: [],
    ownerName: '主人',
    ownerLevel: 'full',
    allow: { private: [], groups: [] },
};
export function commandPrefixesOf(cfg) {
    const list = Array.isArray(cfg?.commandPrefixes) ? cfg.commandPrefixes : [];
    const cleaned = [
        ...new Set(list
            .filter((x) => x === null || (typeof x === 'string' && x.trim()))
            .map((x) => (x === null ? null : x.trim()))),
    ];
    return cleaned.length ? cleaned : GLOBAL_CONFIG_DEFAULTS.commandPrefixes;
}
