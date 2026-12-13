import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { pluginPackage } from "./plugin-package.js";
import { importPreviousV2 } from "./import-version.js";
import { layoutPath, organized, storageRoot } from "./layout.js";
import { join, dirname } from 'node:path';
export function dshHome() {
    return process.env.DSH_HOME || join(homedir(), '.dsh');
}
const checkedParents = new Set();
export function dataDir(...parts) {
    const root = storageRoot();
    if (!checkedParents.has(root)) {
        if (existsSync(join(dirname(root), 'config/.layout-v2')))
            importPreviousV2(root);
        checkedParents.add(root);
    }
    if (organized(root) && parts[0] === 'modules-data' && parts[1]) {
        return join(root, 'data/plugins', pluginPackage(parts[1]), ...parts.slice(2));
    }
    return organized(root) ? join(root, layoutPath(parts.join('/'))) : join(root, ...parts);
}
export function pluginDataDir(id, instance) {
    return dataDir('modules-data', id, ...(instance ? ['instances', instance] : []));
}
export function ensureDir(p) {
    mkdirSync(p, { recursive: true });
    return p;
}
const sleepSync = (ms) => {
    try {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    }
    catch { }
};
export function readJson(file, fallback) {
    for (let i = 0; i < 3; i++) {
        try {
            let text = readFileSync(file, 'utf8');
            if (text.charCodeAt(0) === 0xfeff)
                text = text.slice(1);
            if (!text.trim())
                throw Object.assign(new Error(`文件是空的：${file}`), { code: 'EMPTYFILE' });
            return JSON.parse(text);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                break;
            if (i < 2)
                sleepSync(40);
        }
    }
    return typeof fallback === 'function' ? fallback() : fallback;
}
export function writeJson(file, value) {
    ensureDir(dirname(file));
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    renameSync(tmp, file);
}
export { existsSync };
