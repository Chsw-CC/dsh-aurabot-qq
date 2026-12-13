import { isDeepStrictEqual } from 'node:util';
import { publicConfig } from "../../../../src/core/config/panel.js";
import { normalize } from "../../../../src/core/config/state/normalize.js";
import { deepMerge } from "../../../../src/core/config/state/shared.js";
import { DEFAULTS } from "../../../../src/core/config/shape/defaults.js";
import { sectionsByPlugin } from "../../../../src/core/config/plugin-sections.js";
const featureSwitches = new Set(['voice', 'imageGen', 'stickers', 'song', 'mood', 'memory']);
export function moduleDefaults(mod, cfg) {
    const sections = {};
    for (const key of mod.builtin ? sectionsByPlugin[mod.id] || [] : []) {
        sections[key] = structuredClone(DEFAULTS[key]);
        if (featureSwitches.has(key) && typeof cfg[key]?.enabled === 'boolean')
            sections[key].enabled = cfg[key].enabled;
    }
    const settings = structuredClone(mod.defaults || {});
    const flag = mod.flag && cfg.ext[mod.id]?.[mod.flag];
    if (typeof flag === 'boolean')
        settings[mod.flag] = flag;
    const shared = mod.builtin && mod.id === 'video'
        ? { local: { videoTimeoutMin: DEFAULTS.local.videoTimeoutMin } }
        : {};
    return { sections, settings, shared };
}
export function resetModuleBase(cfg, mod) {
    const { sections, settings, shared } = moduleDefaults(mod, cfg);
    const instances = cfg.ext[mod.id]?.instances;
    if (instances)
        settings.instances = instances;
    const sharedSections = Object.fromEntries(Object.entries(shared).map(([key, values]) => [key, { ...cfg[key], ...values }]));
    return { ...cfg, ...sharedSections, ...sections, ext: { ...cfg.ext, [mod.id]: settings } };
}
export function resetPreview(mod, cfg, fields) {
    const reset = normalize(resetModuleBase(cfg, mod));
    const keys = mod.builtin ? sectionsByPlugin[mod.id] || [] : [];
    const effective = deepMerge(mod.defaults || {}, cfg.ext[mod.id] || {});
    const { shared } = moduleDefaults(mod, cfg);
    const sharedChanged = Object.entries(shared).some(([group, values]) => Object.entries(values).some(([key, value]) => !isDeepStrictEqual(cfg[group]?.[key], value)));
    const changed = sharedChanged ||
        keys.some((key) => !isDeepStrictEqual(cfg[key], reset[key])) ||
        !isDeepStrictEqual(effective, reset.ext[mod.id]);
    const view = publicConfig(changed ? reset : cfg, fields);
    return {
        changed,
        shared,
        sections: Object.fromEntries(keys.map((key) => [key, view[key]])),
        settings: view.ext[mod.id],
    };
}
