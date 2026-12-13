import { existsSync, readFileSync } from 'node:fs';
import { Schema } from "../../sdk/index.js";
import { defineTool, int, str } from "../../../src/tools/index.js";
import { gifFrames } from "../../../src/core/message/media/inspect.js";
import { imageToolBlock } from "../../../src/core/message/media/img.js";
import { gifBufferToGrid, Semaphore } from "./engine.js";
export const name = 'GIF 帧转图片';
export const botScoped = false;
export const description = '按画面变化智能抽取 GIF 关键帧并拼成自适应九宫格静态大图（≤1MB），让模型真正看懂动图动作。';
export const usage = '开启后会自动把聊天里收到的多帧 GIF 动图按视觉变化抽帧拼成紧凑静态网格图（跳过长时间静止帧，最多 3×3 九宫格，单图 ≤1MB），同时向模型提供 `aura-tool-gif_to_grid` 按需解析本地或网络 GIF。依赖内置 **FFmpeg** 服务。';
export const config = Schema.object({
    autoConvertInbound: Schema.boolean().default(true).title('自动将聊天收到的 GIF 转为关键帧网格图'),
    maxFrames: Schema.number()
        .min(2)
        .max(9)
        .step(1)
        .default(9)
        .title('最多提取关键帧数（上限 3×3 九宫格）'),
    changeThreshold: Schema.number()
        .min(0.01)
        .max(0.5)
        .step(0.01)
        .default(0.06)
        .title('画面变化敏感阈值（越小越敏感，默认 0.06）'),
    maxSizeKb: Schema.number()
        .min(128)
        .max(1024)
        .step(32)
        .default(960)
        .title('输出静态图体积上限（KB，最大 1024）'),
    cellMaxSide: Schema.number()
        .min(160)
        .max(640)
        .step(32)
        .default(384)
        .title('单格最大边长（像素）'),
    format: Schema.union(['jpeg', 'webp']).default('jpeg').title('输出图片格式'),
    maxConcurrency: Schema.number().min(1).max(6).step(1).default(2).title('最大并发转码数'),
});
export function apply(ctx) {
    const concurrency = Math.max(1, Math.min(6, Number(ctx.config.maxConcurrency) || 2));
    const limiter = new Semaphore(concurrency);
    function buildOptions(overrides = {}) {
        const ffmpegSvc = ctx.get?.('ffmpeg');
        return {
            maxFrames: Number(ctx.config.maxFrames) || 9,
            changeThreshold: Number(ctx.config.changeThreshold) || 0.06,
            maxSizeKb: Number(ctx.config.maxSizeKb) || 960,
            cellMaxSide: Number(ctx.config.cellMaxSide) || 384,
            format: ctx.config.format === 'webp' ? 'webp' : 'jpeg',
            ffmpegPath: ctx.root.config.local?.ffmpegPath || '',
            ...(ffmpegSvc?.run ? { runFfmpeg: (args, opts) => ffmpegSvc.run(args, opts) } : {}),
            ...overrides,
        };
    }
    async function convertBuffer(buf, overrides = {}) {
        return limiter.run(() => gifBufferToGrid(buf, buildOptions(overrides)));
    }
    ctx.on('prompt', async (content, info) => {
        if (ctx.config.autoConvertInbound === false)
            return content;
        if (!Array.isArray(content) || !['private', 'group'].includes(info?.chat?.kind || ''))
            return content;
        let changed = false;
        const notes = [];
        const next = await Promise.all(content.map(async (block) => {
            if (!block || block.type !== 'image' || block.mediaType !== 'image/gif' || !block.data)
                return block;
            try {
                const raw = Buffer.isBuffer(block.data)
                    ? block.data
                    : Buffer.from(String(block.data), 'base64');
                if (gifFrames(raw) <= 1)
                    return block;
                const grid = await convertBuffer(raw);
                changed = true;
                notes.push(`动图已按画面变化抽取 ${grid.selectedIndices.length}/${grid.totalFrames} 个关键帧并拼成 ${grid.cols}×${grid.rows} 静态网格图（请按从左到右、从上到下的时间顺序理解动作）。`);
                return {
                    ...block,
                    data: grid.buffer.toString('base64'),
                    mediaType: grid.mediaType,
                };
            }
            catch (error) {
                ctx.logger?.debug?.('GIF 自动抽帧拼图失败，保留原图：', error instanceof Error ? error.message : error);
                return block;
            }
        }));
        if (!changed)
            return content;
        const note = `[GIF 关键帧说明] ${notes.join(' ')}`;
        if (info?.chat?.chatId && typeof ctx.reminder?.turn === 'function') {
            ctx.reminder.turn(info.chat.chatId, note);
            return next;
        }
        return [{ type: 'text', text: note }, ...next];
    });
    ctx.toolSummary?.('将 GIF 关键帧拼成静态网格图供查看。');
    ctx.tool((where) => {
        if (!['private', 'group'].includes(where.target?.type || ''))
            return [];
        return [
            defineTool({
                name: 'gif_to_grid',
                description: '将指定本地路径或 http/https 链接的 GIF 动图按画面变化智能抽帧，拼成不超过 1MB 的静态网格大图（最多 3×3 九宫格），便于一次看懂整段动图变化。',
                properties: {
                    source: str('GIF 图片的本地文件路径或 http/https 链接'),
                    maxFrames: int('最多提取的关键帧数（2~9，默认按插件配置）'),
                },
                required: ['source'],
                slow: '正在把这张动图按动作变化拆成关键帧拼图…',
                render: (_args, value) => {
                    const val = (value ?? {});
                    const blocks = [
                        {
                            type: 'text',
                            text: val.ok === false
                                ? '✗ ' + (val.message || '转换失败')
                                : val.message || '✓ 已生成 GIF 关键帧网格图',
                        },
                    ];
                    if (val.image && val.image.attachment)
                        blocks.push({ ...val.image, type: 'image' });
                    return blocks;
                },
                execute: async ({ source, maxFrames }) => {
                    const target = String(source || '').trim();
                    if (!target)
                        return { ok: false, message: '请提供 GIF 文件路径或链接' };
                    let buf;
                    if (/^https?:\/\//i.test(target)) {
                        const resp = await fetch(target, { signal: AbortSignal.timeout(15_000) });
                        if (!resp.ok)
                            return { ok: false, message: `下载 GIF 失败（HTTP ${resp.status}）` };
                        buf = Buffer.from(await resp.arrayBuffer());
                    }
                    else {
                        if (!existsSync(target))
                            return { ok: false, message: '找不到指定的本地 GIF 文件' };
                        buf = readFileSync(target);
                    }
                    const grid = await convertBuffer(buf, maxFrames ? { maxFrames: Number(maxFrames) } : {});
                    const img = ctx.harness
                        ? await imageToolBlock(ctx.harness, grid.buffer, {
                            ffmpegPath: ctx.root.config.local?.ffmpegPath,
                            maxSide: 1400,
                            maxBytes: 1024 * 1024,
                        })
                        : null;
                    return {
                        ok: true,
                        totalFrames: grid.totalFrames,
                        selectedFrames: grid.selectedIndices.length,
                        selectedIndices: grid.selectedIndices,
                        layout: `${grid.cols}x${grid.rows}`,
                        bytes: grid.bytes,
                        ...(img ? { image: img } : {}),
                        message: `已从 ${grid.totalFrames} 帧中按画面变化抽取 ${grid.selectedIndices.length} 个关键帧，拼成 ${grid.cols}×${grid.rows} 静态网格图（${Math.round(grid.bytes / 1024)} KB），请按从左到右、从上到下顺序阅读。`,
                    };
                },
            }),
        ];
    }, ['gif_to_grid']);
    const api = { convertBuffer };
    ctx.provide('gif-to-grid', api);
    return api;
}
