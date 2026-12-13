import { isSchema, schemaToSettings, validateSchema, } from "../../config/shape/schema.js";
import { normalizePluginEdit } from "./settings.js";
function describe(def) {
    const schema = isSchema(def.config) ? def.config : undefined;
    return {
        id: def.id,
        name: def.name || def.id,
        protocol: def.protocol,
        platforms: Array.isArray(def.platforms) ? def.platforms.filter((p) => p !== '*') : [],
        reusable: Boolean(def.reusable),
        fields: (schema ? schemaToSettings(schema) : undefined) ??
            def.settings ??
            [],
        validate: (settings) => schema ? validateSchema(schema, settings) : undefined,
        normalize: (old, next) => normalizePluginEdit({ ...def, settings: (schema ? schemaToSettings(schema) : undefined) ?? def.settings }, old, next),
    };
}
export function createAdapterCatalog(builtins, live, installed, allowUser, useBuiltin, removed = () => false) {
    function candidates() {
        return allowUser()
            ? [...installed.values()].filter((source) => !removed(source.id) && !(builtins.has(source.id) && useBuiltin(source.id)))
            : [];
    }
    function list() {
        const packages = new Map([...builtins]
            .filter(([id, def]) => def.kind === 'adapter' && !removed(id))
            .map(([id, def]) => [id, describe(def)]));
        for (const source of candidates()) {
            packages.delete(source.id);
            const current = live.get(source.id) ?? [...live.values()].find((rec) => rec.moduleId === source.id);
            if (current?.source === 'user') {
                if (current.def.kind === 'adapter')
                    packages.set(source.id, describe(current.def));
                continue;
            }
            const { manifest } = source;
            if (manifest?.kind === 'adapter')
                packages.set(source.id, describe({ ...manifest, id: source.id }));
        }
        return [...packages.values()];
    }
    function resolve(id) {
        return list().find((adapter) => adapter.id === id);
    }
    return { list, resolve };
}
