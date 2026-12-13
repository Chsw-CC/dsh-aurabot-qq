import { constants } from 'node:fs';
import { copyFile, mkdir, realpath, stat, unlink } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { workspaceDirOf } from "../../../src/core/config/workspace.js";
export async function importWorkspaceFile(cfg, input) {
    if (!cfg.files?.enabled)
        throw Error('请先开启文件发送。');
    if (typeof input !== 'string' || !isAbsolute(input))
        throw Error('请提供源文件的绝对路径。');
    const source = await realpath(input);
    const limit = Math.max(1, Number(cfg.files.maxMB) || 50) * 1024 * 1024;
    const info = await stat(source);
    if (!info.isFile() || info.size > limit)
        throw Error('请选择大小在文件发送上限以内的普通文件。');
    const workspace = workspaceDirOf(cfg);
    await mkdir(workspace, { recursive: true });
    const destination = join(await realpath(workspace), randomUUID() + '-' + basename(source));
    await copyFile(source, destination, constants.COPYFILE_EXCL);
    if ((await stat(destination)).size > limit) {
        await unlink(destination);
        throw Error('文件超过大小上限。');
    }
    return destination;
}
