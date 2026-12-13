import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
export function storageBase() {
    return resolve(process.env.AURABOT_DATA_DIR ||
        join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'plugins-data', 'aurabot'));
}
export function storageRoot() {
    const base = storageBase();
    return basename(base) === 'v2' ? base : join(base, 'v2');
}
