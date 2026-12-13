import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pluginDataDir } from "../../../src/core/store/index.js";
export function sessionFile(dataDir, uid) {
    if (typeof uid !== 'string' || !/^\d{1,32}$/.test(uid))
        throw Error('无效的哔哩哔哩 UID');
    return join(dataDir, 'adapter', 'adapter-bilibili', uid + '.json');
}
export function readSession(file) {
    let raw;
    try {
        raw = readFileSync(file, 'utf8');
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return;
        throw error;
    }
    try {
        const { cookie } = JSON.parse(raw);
        if (typeof cookie === 'string' && cookie && !/[\r\n]/.test(cookie))
            return cookie;
    }
    catch { }
    throw Error('哔哩哔哩登录缓存损坏，请重新扫码');
}
export function writeSession(file, cookie) {
    if (!cookie || /[\r\n]/.test(cookie))
        throw Error('哔哩哔哩登录凭据无效');
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
        writeFileSync(temp, JSON.stringify({ cookie }) + '\n', { mode: 0o600, flag: 'wx' });
        renameSync(temp, file);
    }
    finally {
        rmSync(temp, { force: true });
    }
}
export function accountDirectory() {
    return join(pluginDataDir('bilibili'), 'accounts');
}
export function accountFile(uid, directory = accountDirectory()) {
    if (typeof uid !== 'string' || !/^\d{1,32}$/.test(uid))
        throw Error('无效的哔哩哔哩 UID');
    return join(directory, uid + '.json');
}
export function listAccounts(directory = accountDirectory()) {
    try {
        return readdirSync(directory)
            .filter((name) => /^\d{1,32}\.json$/.test(name))
            .map((name) => name.slice(0, -5));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
}
