import { deepMerge, isObj } from "./state/shared.js";
function restoreCompositeFields(target, patch, fields) {
    for (const field of fields) {
        if (!Object.hasOwn(patch, field.key))
            continue;
        const value = patch[field.key];
        if (field.type === 'dict' || field.type === 'variant')
            target[field.key] = structuredClone(value);
        else if (field.fields && isObj(value) && isObj(target[field.key]))
            restoreCompositeFields(target[field.key], value, field.fields);
    }
}
export function mergePluginSettings(base, patch, fields) {
    const result = deepMerge(base, patch);
    if (isObj(patch))
        restoreCompositeFields(result, patch, fields);
    return result;
}
export function instanceSettings(settings, fields, instance) {
    const base = { ...settings };
    delete base.instances;
    if (!instance)
        return base;
    for (const field of fields)
        if (field.key && field.type === 'password')
            delete base[field.key];
    const rows = Array.isArray(settings?.instances) ? settings.instances : [];
    const own = rows.find((row) => isObj(row) && (row.id ?? row.name) === instance);
    return mergePluginSettings(base, own?.config, fields);
}
function view(config, fields) {
    const result = {};
    for (const { key, type } of fields) {
        if (!Object.hasOwn(config, key))
            continue;
        if (type === 'password') {
            result[key] = '';
            result[key + 'Set'] = Boolean(config[key]);
        }
        else {
            result[key] = config[key];
        }
    }
    return result;
}
export function publicPluginSettings(ext, schemas) {
    const result = {};
    for (const [id, config] of Object.entries(ext)) {
        const fields = schemas.get(id);
        if (!fields)
            continue;
        const form = view(config, fields);
        if (Array.isArray(config.instances))
            form.instances = config.instances.filter(isObj).map((row) => ({
                id: row.id ?? row.name,
                label: row.label,
                enabled: row.enabled,
                config: view(isObj(row.config) ? row.config : {}, fields),
            }));
        result[id] = form;
    }
    return result;
}
function restore(config, old, fields) {
    for (const { key, type } of fields) {
        if (type !== 'password')
            continue;
        const value = config[key];
        if (value === null)
            config[key] = '';
        else if (value === '' || value === undefined) {
            if (Object.hasOwn(old, key))
                config[key] = old[key];
            else
                delete config[key];
        }
        delete config[key + 'Set'];
    }
}
export function restorePluginSettings(next, previous, incoming, schemas) {
    if (!isObj(incoming))
        return;
    for (const [id, patch] of Object.entries(incoming)) {
        const fields = schemas.get(id);
        if (!fields || !isObj(patch) || !isObj(next[id]))
            continue;
        const old = previous[id] ?? {};
        const config = (next[id] = structuredClone(next[id]));
        restoreCompositeFields(config, patch, fields);
        restore(config, old, fields);
        if (!Array.isArray(patch.instances) || !Array.isArray(config.instances))
            continue;
        const prior = new Map((Array.isArray(old.instances) ? old.instances : [])
            .filter(isObj)
            .map((row) => [row.id ?? row.name, row.config]));
        for (const row of config.instances.filter(isObj)) {
            const original = prior.get(row.id ?? row.name);
            row.config = {
                ...(isObj(original) ? original : {}),
                ...(isObj(row.config) ? row.config : {}),
            };
            restore(row.config, isObj(original) ? original : {}, fields);
        }
    }
}
