import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findFfmpeg } from "../../../../src/core/runtime/executable.js";
const execute = promisify(execFile);
export async function audioVideo(blob, color, signal) {
    const ffmpeg = findFfmpeg('');
    if (!ffmpeg)
        throw Error('云湖原生音频转视频上传需要 FFmpeg');
    const rgb = color?.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    const hex = rgb
        ? rgb
            .slice(1, 4)
            .map((value) => Math.min(255, Number(value)).toString(16).padStart(2, '0'))
            .join('')
        : /^#[a-f\d]{6}$/i.test(color)
            ? color.slice(1)
            : '800080';
    const dir = await mkdtemp(join(tmpdir(), 'aurabot-yunhu-'));
    const input = join(dir, 'source'), output = join(dir, 'audio.mp4');
    try {
        await writeFile(input, Buffer.from(await blob.arrayBuffer()), { mode: 0o600, signal });
        await execute(ffmpeg, [
            '-nostdin',
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=c=0x' + hex + ':s=640x480:r=1',
            '-protocol_whitelist',
            'file,pipe',
            '-i',
            input,
            '-map',
            '0:v',
            '-map',
            '1:a:0',
            '-shortest',
            '-c:v',
            'libx264',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            output,
        ], { windowsHide: true, signal });
        return new Blob([new Uint8Array(await readFile(output, { signal }))], { type: 'video/mp4' });
    }
    finally {
        await Promise.all([rm(input, { force: true }), rm(output, { force: true })]);
        await rmdir(dir);
    }
}
