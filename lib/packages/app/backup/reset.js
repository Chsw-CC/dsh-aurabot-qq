import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, realpathSync, renameSync, unlinkSync, writeFileSync, } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { storageRoot } from "../../../src/core/store/layout.js";
import { tempRoot, cacheDirectory } from "../../../src/core/store/temp.js";
import { BACKUP_DIR_NAME, RESET_MARKER as marker, ROLLBACK_MARKER as rollbackMarker, RUNTIME_FILES as runtimeFiles, archiveEntry, copyDirectory, createFullSnapshot, formatSnapshotStamp, hasConfigProof, listHistorySnapshots, resolveSnapshotDir, snapshotRoot as resetRoot, snapshotsParentDir, } from "./snapshot.js";
export { BACKUP_DIR_NAME, createFullSnapshot, listHistorySnapshots, snapshotsParentDir, };
export const resetPending = () => existsSync(join(storageRoot(), marker));
export const rollbackPending = () => existsSync(join(storageRoot(), rollbackMarker));
export function scheduleReset(backup = true) {
    const root = resetRoot();
    if (resetPending())
        return;
    if (!lstatSync(join(root, existsSync(join(root, 'config', 'global.json')) ? 'config/global.json' : 'config.json')).isFile())
        throw Error('无法确认当前 AuraBot 数据目录');
    writeFileSync(join(root, marker), JSON.stringify({ root, id: randomUUID(), backup }), {
        flag: 'wx',
        mode: 0o600,
    });
}
export function cancelReset() {
    if (!resetPending())
        return;
    const root = resetRoot();
    const archive = requestedArchive(root);
    if (JSON.parse(readFileSync(join(root, marker), 'utf8')).purging)
        throw Error('数据清理已经开始，请重试以完成重置');
    if (existsSync(archive))
        throw Error('数据归档尚未完成，请重试重置');
    unlinkSync(join(root, marker));
}
function requestedArchive(root) {
    const file = join(root, marker);
    const request = JSON.parse(readFileSync(file, 'utf8'));
    if (request.root !== root)
        throw Error('重置请求与数据目录不符');
    if (request.id === undefined) {
        request.id = randomUUID();
        const temp = join(root, marker + '.' + request.id);
        writeFileSync(temp, JSON.stringify(request), { flag: 'wx', mode: 0o600 });
        renameSync(temp, file);
    }
    if (typeof request.id !== 'string' ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id))
        throw Error('重置请求编号无效');
    return join(snapshotsParentDir(root), basename(root) + '-before-reset-' + request.id);
}
export function applyPendingReset() {
    if (!resetPending())
        return;
    const root = resetRoot();
    const archive = requestedArchive(root);
    const resuming = existsSync(archive);
    if (resuming &&
        (!lstatSync(archive).isDirectory() || relative(archive, realpathSync(archive)) !== ''))
        throw Error('重置归档目录无效');
    const relativeConfig = [root, archive].some((dir) => existsSync(join(dir, 'config', 'global.json')))
        ? 'config/global.json'
        : 'config.json';
    const config = join(root, relativeConfig);
    const request = JSON.parse(readFileSync(join(root, marker), 'utf8'));
    const proof = resuming && !existsSync(config) ? join(archive, relativeConfig) : config;
    if (!(request.backup === false && request.purging === true && !existsSync(config)) &&
        !lstatSync(proof).isFile()) {
        throw Error('无法确认当前 AuraBot 数据目录');
    }
    if (request.backup === false) {
        if (resuming)
            throw Error('上一次归档未完成，无法切换重置方式');
        if (!request.purging) {
            const next = join(root, marker + '.tmp-' + request.id);
            writeFileSync(next, JSON.stringify({ ...request, purging: true }), { mode: 0o600 });
            renameSync(next, join(root, marker));
        }
        if (existsSync(tempRoot()))
            rmSync(cacheDirectory(), { recursive: true, force: true, maxRetries: 4 });
        for (const entry of readdirSync(root)) {
            if ([
                BACKUP_DIR_NAME,
                marker,
                relativeConfig.split('/')[0],
                'dev-build.pid',
                'dsh-dev.err.log',
                'dsh-dev.out.log',
            ].includes(entry))
                continue;
            rmSync(join(root, entry), { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
        }
        rmSync(join(root, relativeConfig.split('/')[0]), {
            recursive: relativeConfig.includes('/'),
            force: true,
        });
        unlinkSync(join(root, marker));
        return;
    }
    const backupRoot = snapshotsParentDir(root);
    if (!existsSync(backupRoot))
        mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
    if (!resuming)
        mkdirSync(archive, { mode: 0o700 });
    const rollback = [];
    try {
        for (const name of readdirSync(root)) {
            if (name === BACKUP_DIR_NAME || runtimeFiles.has(name))
                continue;
            archiveEntry(join(root, name), join(archive, name), rollback);
        }
        unlinkSync(join(root, marker));
    }
    catch (error) {
        for (const undo of rollback.reverse())
            undo();
        if (!resuming) {
            try {
                rmdirSync(archive);
            }
            catch { }
        }
        throw error;
    }
    return archive;
}
export function scheduleRollback(snapshotId) {
    const root = resetRoot();
    if (resetPending())
        throw Error('当前有待执行的重置任务，请先处理');
    if (rollbackPending())
        return;
    resolveSnapshotDir(root, snapshotId);
    writeFileSync(join(root, rollbackMarker), JSON.stringify({ root, snapshotId, archiveId: randomUUID(), createdAt: Date.now() }), { flag: 'wx', mode: 0o600 });
}
export function cancelRollback() {
    if (!rollbackPending())
        return;
    const root = resetRoot();
    unlinkSync(join(root, rollbackMarker));
}
export function applyPendingRollback() {
    if (!rollbackPending())
        return;
    const root = resetRoot();
    const markerPath = join(root, rollbackMarker);
    const request = JSON.parse(readFileSync(markerPath, 'utf8'));
    if (request.root !== root)
        throw Error('回滚请求与数据目录不符');
    const sourceDir = resolveSnapshotDir(root, String(request.snapshotId || ''));
    const archiveId = typeof request.archiveId === 'string' && request.archiveId ? request.archiveId : randomUUID();
    const stamp = formatSnapshotStamp(new Date(Number(request.createdAt) || Date.now()));
    const archiveName = `${basename(root)}-before-rollback-${stamp}-${archiveId.slice(0, 8)}`;
    const backupRoot = snapshotsParentDir(root);
    if (!existsSync(backupRoot))
        mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
    const archiveDir = join(backupRoot, archiveName);
    const hasCurrent = hasConfigProof(root);
    if (hasCurrent && !existsSync(archiveDir)) {
        mkdirSync(archiveDir, { mode: 0o700 });
        const rollbackUndo = [];
        try {
            for (const name of readdirSync(root)) {
                if (name === BACKUP_DIR_NAME || runtimeFiles.has(name))
                    continue;
                archiveEntry(join(root, name), join(archiveDir, name), rollbackUndo);
            }
        }
        catch (error) {
            for (const undo of rollbackUndo.reverse())
                undo();
            try {
                rmdirSync(archiveDir);
            }
            catch { }
            throw error;
        }
    }
    else if (!hasCurrent) {
        for (const name of readdirSync(root)) {
            if (name === BACKUP_DIR_NAME || runtimeFiles.has(name))
                continue;
            rmSync(join(root, name), { recursive: true, force: true, maxRetries: 4 });
        }
    }
    copyDirectory(sourceDir, root);
    if (existsSync(markerPath))
        unlinkSync(markerPath);
    return { snapshotId: request.snapshotId, archivedCurrent: hasCurrent ? archiveDir : '' };
}
