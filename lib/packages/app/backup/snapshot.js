import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { storageRoot } from "../../../src/core/store/layout.js";
import { dshHome } from "../../../src/core/store/index.js";
import { ROOT } from "../../../src/core/support/util/root.js";
export const BACKUP_DIR_NAME = '.backup';
export const RESET_MARKER = '.aurabot-reset-request.json';
export const ROLLBACK_MARKER = '.aurabot-rollback-request.json';
export const RUNTIME_FILES = new Set([
    'dev-build.pid',
    'dsh-dev.err.log',
    'dsh-dev.out.log',
    RESET_MARKER,
    ROLLBACK_MARKER,
]);
export function snapshotRoot() {
    const dir = resolve(storageRoot());
    if (!isAbsolute(storageRoot()) ||
        lstatSync(dir).isSymbolicLink() ||
        relative(dir, realpathSync(dir)) !== '') {
        throw Error('数据目录必须是独立的实际目录');
    }
    for (const path of [homedir(), dshHome(), tmpdir(), ROOT, process.cwd()]) {
        const child = relative(dir, resolve(path));
        if (!child || (!isAbsolute(child) && child.split(/[\\/]/)[0] !== '..')) {
            throw Error('不能重置系统、宿主或项目目录');
        }
    }
    return dir;
}
export function snapshotsParentDir(root = snapshotRoot()) {
    return join(root, BACKUP_DIR_NAME);
}
export function hasConfigProof(dir) {
    return ((existsSync(join(dir, 'config', 'global.json')) &&
        lstatSync(join(dir, 'config', 'global.json')).isFile()) ||
        (existsSync(join(dir, 'config.json')) && lstatSync(join(dir, 'config.json')).isFile()));
}
export function measureDir(dir, depth = 0) {
    let sizeBytes = 0;
    let files = 0;
    if (depth > 16)
        return { sizeBytes, files };
    let entries;
    try {
        entries = readdirSync(dir);
    }
    catch {
        return { sizeBytes, files };
    }
    for (const name of entries) {
        if (name === BACKUP_DIR_NAME || RUNTIME_FILES.has(name))
            continue;
        const full = join(dir, name);
        try {
            const st = lstatSync(full);
            if (st.isSymbolicLink())
                continue;
            if (st.isDirectory()) {
                const sub = measureDir(full, depth + 1);
                sizeBytes += sub.sizeBytes;
                files += sub.files;
            }
            else if (st.isFile()) {
                sizeBytes += st.size;
                files += 1;
            }
        }
        catch { }
    }
    return { sizeBytes, files };
}
export function copyDirectory(source, target, progress, skipped, relPrefix = '') {
    if (!existsSync(target))
        mkdirSync(target, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(source)) {
        if (name === BACKUP_DIR_NAME || RUNTIME_FILES.has(name))
            continue;
        const src = join(source, name);
        const dst = join(target, name);
        const rel = relPrefix ? `${relPrefix}/${name}` : name;
        try {
            const st = lstatSync(src);
            if (st.isSymbolicLink())
                continue;
            if (st.isDirectory()) {
                copyDirectory(src, dst, progress, skipped, rel);
            }
            else if (st.isFile()) {
                copyFileSync(src, dst);
                if (progress) {
                    progress.done += 1;
                    progress.onProgress?.({ done: progress.done, total: progress.total });
                }
            }
        }
        catch {
            skipped?.push(rel);
        }
    }
}
export function archiveEntry(source, target, rollback) {
    const entry = lstatSync(source);
    if (!existsSync(target)) {
        try {
            renameSync(source, target);
            rollback.push(() => renameSync(target, source));
            return;
        }
        catch (error) {
            if (!entry.isDirectory() ||
                entry.isSymbolicLink() ||
                !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
                throw error;
            }
            mkdirSync(target);
            rollback.push(() => rmdirSync(target));
        }
    }
    else if (!entry.isDirectory() ||
        entry.isSymbolicLink() ||
        !lstatSync(target).isDirectory() ||
        lstatSync(target).isSymbolicLink()) {
        throw Error('归档中已有同名条目：' + basename(target));
    }
    for (const name of readdirSync(source))
        archiveEntry(join(source, name), join(target, name), rollback);
    try {
        rmdirSync(source);
        rollback.push(() => mkdirSync(source));
    }
    catch (error) {
        if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code) || readdirSync(source).length)
            throw error;
    }
}
export function snapshotPrefixes(root) {
    const base = basename(root);
    return {
        backup: base + '-backup-',
        reset: base + '-before-reset-',
        rollback: base + '-before-rollback-',
    };
}
function snapshotLabel(kind) {
    if (kind === 'backup')
        return '手动完整备份';
    if (kind === 'reset')
        return '重置前备份';
    return '回滚前自动备份';
}
export function formatSnapshotStamp(now = new Date()) {
    return now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}
export function createFullSnapshot(options = {}) {
    const root = snapshotRoot();
    if (!hasConfigProof(root))
        throw Error('无法确认当前 AuraBot 数据目录');
    const kind = options.kind ?? 'backup';
    const now = options.now ?? new Date();
    const suffix = (options.id || randomUUID()).slice(0, 8);
    const prefixes = snapshotPrefixes(root);
    const id = `${prefixes[kind]}${formatSnapshotStamp(now)}-${suffix}`;
    const parent = snapshotsParentDir(root);
    if (!existsSync(parent))
        mkdirSync(parent, { recursive: true, mode: 0o700 });
    const target = join(parent, id);
    const staging = join(parent, `.${id}.tmp-${randomUUID().slice(0, 8)}`);
    const initial = measureDir(root);
    const progress = { done: 0, total: initial.files, onProgress: options.onProgress };
    const skipped = [];
    options.onProgress?.({ done: 0, total: initial.files });
    try {
        copyDirectory(root, staging, progress, skipped);
        renameSync(staging, target);
    }
    catch (error) {
        try {
            if (existsSync(staging))
                rmSync(staging, { recursive: true, force: true, maxRetries: 4 });
        }
        catch { }
        throw error;
    }
    const stats = measureDir(target);
    return {
        id,
        kind,
        label: snapshotLabel(kind),
        createdAt: Math.round(now.getTime()),
        sizeBytes: stats.sizeBytes,
        files: stats.files,
        path: target,
        skipped,
    };
}
export function listHistorySnapshots() {
    let root;
    try {
        root = snapshotRoot();
    }
    catch {
        return [];
    }
    const parent = snapshotsParentDir(root);
    if (!existsSync(parent))
        return [];
    const prefixes = snapshotPrefixes(root);
    const list = [];
    for (const name of readdirSync(parent)) {
        const kind = name.startsWith(prefixes.backup)
            ? 'backup'
            : name.startsWith(prefixes.reset)
                ? 'reset'
                : name.startsWith(prefixes.rollback)
                    ? 'rollback'
                    : null;
        if (!kind)
            continue;
        const full = join(parent, name);
        try {
            const st = lstatSync(full);
            if (!st.isDirectory() || st.isSymbolicLink())
                continue;
            if (relative(full, realpathSync(full)) !== '')
                continue;
            if (!hasConfigProof(full))
                continue;
            const stats = measureDir(full);
            list.push({
                id: name,
                kind,
                label: snapshotLabel(kind),
                createdAt: Math.round(st.mtimeMs || st.birthtimeMs || Date.now()),
                sizeBytes: stats.sizeBytes,
                files: stats.files,
                path: full,
            });
        }
        catch { }
    }
    return list.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}
export function resolveSnapshotDir(root, snapshotId) {
    if (!snapshotId ||
        snapshotId.includes('/') ||
        snapshotId.includes('\\') ||
        snapshotId.includes('..')) {
        throw Error('历史快照名称无效');
    }
    const prefixes = snapshotPrefixes(root);
    if (!snapshotId.startsWith(prefixes.backup) &&
        !snapshotId.startsWith(prefixes.reset) &&
        !snapshotId.startsWith(prefixes.rollback)) {
        throw Error('不支持恢复非 AuraBot 历史快照目录');
    }
    const full = join(snapshotsParentDir(root), snapshotId);
    if (!existsSync(full))
        throw Error('找不到对应的历史快照');
    const st = lstatSync(full);
    if (!st.isDirectory() || st.isSymbolicLink() || relative(full, realpathSync(full)) !== '') {
        throw Error('历史快照目录无效');
    }
    if (!hasConfigProof(full))
        throw Error('历史快照缺少有效配置文件');
    return full;
}
