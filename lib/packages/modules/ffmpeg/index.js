import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { findFfmpeg } from "../../../src/core/runtime/executable.js";
import { binaryBuild, installBinary } from "./install.js";
const execute = promisify(execFile);
export const kind = 'service';
export const name = 'FFmpeg';
export const usage = '在这里检查 **FFmpeg** 是否可用。未找到程序时，可安装或指定本机可执行文件，供点歌、翻唱等插件处理音视频。';
export const description = '检测本机媒体工具，为插件提供音视频转码与处理。';
export { createFfmpegPanel as panel } from "./panel.js";
export function apply(ctx) {
    const path = () => {
        const found = findFfmpeg(ctx.root.config.local?.ffmpegPath || '');
        return found ? resolve(found) : '';
    };
    const verify = async (file) => {
        const { stdout } = await ctx.scope.run((signal) => execute(file, ['-version'], { timeout: 5000, windowsHide: true, signal }));
        if (!/^ffmpeg version /im.test(stdout))
            throw Error('所选程序未返回 FFmpeg 版本');
    };
    let pending;
    const service = {
        path,
        async run(args, { timeoutMs = 120_000, signal, cwd, } = {}) {
            const file = path();
            if (!file)
                throw Error('未找到 FFmpeg，请在服务插件里安装或指定路径');
            if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string'))
                throw Error('FFmpeg 参数应为字符串数组');
            return ctx.scope.run((combined) => execute(file, args, {
                encoding: 'buffer',
                timeout: timeoutMs,
                windowsHide: true,
                cwd,
                maxBuffer: 32 * 1024 * 1024,
                signal: combined,
            }), signal);
        },
    };
    ctx.provide('ffmpeg', service);
    ctx.server.get('/ffmpeg/status', () => ({
        ok: true,
        path: path(),
        downloadable: Boolean(binaryBuild()),
    }));
    ctx.server.post('/ffmpeg/install', async () => {
        try {
            const existing = path();
            const file = existing ||
                (await (pending ??= ctx.scope
                    .run((signal) => installBinary(signal, verify))
                    .finally(() => {
                    pending = undefined;
                })));
            return { ok: true, path: file };
        }
        catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : '下载失败' };
        }
    });
    return {
        ...service,
        checkService: () => Boolean(path()),
        async testService() {
            const file = path();
            if (!file)
                throw Error('未找到 FFmpeg');
            await verify(file);
        },
    };
}
