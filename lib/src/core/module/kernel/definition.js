import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkDef, namedModuleDef } from "../loader.js";
import { assertEsm, readManifest } from "../manifest.js";
export async function loadDefinition(importer, source) {
    const formatError = assertEsm(source.dir, source.file);
    if (formatError)
        throw new Error(formatError);
    const { mod, stamp } = await importer.load(source);
    const named = namedModuleDef(mod);
    if (!named)
        throw new Error('入口要具名导出 apply(ctx, config)');
    const { manifest } = readManifest(source.dir, { id: source.id });
    const def = {
        ...manifest,
        ...named,
        inject: named.inject ?? manifest?.inject,
        id: source.id,
    };
    if (manifest) {
        if (named.name === source.id.split('/').pop())
            def.name = manifest.name;
        if (def.kind !== 'adapter' &&
            manifest.platforms?.length &&
            (!named.platforms?.length || !manifest.platforms.includes('*')))
            def.platforms = manifest.platforms;
        if (def.kind === 'adapter')
            def.platforms = manifest.kind === 'adapter' ? manifest.platforms : [];
        def.api = Math.max(Number(named.api || 1) || 1, manifest.api);
        if (!named.panel && manifest.panel && !existsSync(resolve(source.dir, String(manifest.panel))))
            delete def.panel;
    }
    const error = checkDef(def, source.id);
    if (error)
        throw new Error(error);
    return { def, stamp };
}
