import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { managedFfmpeg } from "../../../src/core/runtime/executable.js";
import { readZip } from "../../../src/core/module/market/zip.js";
import { builds } from "./builds.js";
export const binaryBuild = () => builds[process.platform + '-' + process.arch];
export async function installBinary(signal, verify) {
    const build = binaryBuild();
    if (!build)
        throw Error('此系统没有预编译包，请安装系统的 FFmpeg 后再检测。');
    const response = await fetch(build.url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
        redirect: 'error',
    });
    if (!response.ok || !response.body)
        throw Error('下载 FFmpeg 失败，HTTP ' + response.status);
    const bytes = Buffer.allocUnsafe(build.size);
    const reader = response.body.getReader();
    let offset = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            if (offset + value.length > bytes.length)
                throw Error('FFmpeg 下载超出预期大小');
            bytes.set(value, offset);
            offset += value.length;
        }
    }
    finally {
        await reader.cancel().catch(() => { });
    }
    if (offset !== build.size || createHash('sha256').update(bytes).digest('hex') !== build.sha256)
        throw Error('FFmpeg 下载校验失败');
    const archive = readZip(bytes, 192 * 1024 * 1024);
    const binary = [...archive.entries()].find(([name]) => /^imageio_ffmpeg\/binaries\/ffmpeg-[^/]+$/.test(name));
    if (!binary)
        throw Error('发行包缺少 FFmpeg 可执行文件');
    const file = managedFfmpeg();
    await mkdir(dirname(file), { recursive: true });
    const temp = join(dirname(file), randomUUID() + extname(file));
    try {
        await writeFile(temp, binary[1], { flag: 'wx', mode: 0o755 });
        await verify(temp);
        signal.throwIfAborted();
        await rename(temp, file);
    }
    finally {
        await rm(temp, { force: true });
    }
    return file;
}
