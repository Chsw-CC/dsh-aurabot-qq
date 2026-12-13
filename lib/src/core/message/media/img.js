var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { findFfmpeg } from "../../runtime/executable.js";
export { findFfmpeg };
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mimeOf } from "./inspect.js";
const resourcesPathOf = () => process.resourcesPath || '';
export async function findSharp({ resourcesPath = resourcesPathOf(), importer = (u) => import(__rewriteRelativeImportExtension(u)), } = {}) {
    try {
        const m = await importer('sharp');
        if (m)
            return m.default || m;
    }
    catch (error) { }
    const cands = resourcesPath
        ? [
            join(resourcesPath, 'app.asar', 'dsh', 'node_modules', 'sharp', 'dist', 'index.mjs'),
            join(resourcesPath, 'dsh', 'node_modules', 'sharp', 'dist', 'index.mjs'),
            join(resourcesPath, 'app', 'node_modules', 'sharp', 'dist', 'index.mjs'),
        ]
        : [];
    for (const file of cands) {
        if (!existsSync(file))
            continue;
        try {
            const m = await importer(pathToFileURL(file).href);
            if (m)
                return m.default || m;
        }
        catch (error) { }
    }
    return null;
}
export async function shrinkWithSharp(sharp, buf, maxSide) {
    if (typeof sharp !== 'function')
        return null;
    try {
        const out = await sharp(buf)
            .rotate()
            .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 82 })
            .toBuffer();
        return Buffer.isBuffer(out) && out.length ? out : null;
    }
    catch (error) {
        return null;
    }
}
export function shrinkImage(buf, maxSide, ffmpeg, { timeoutMs = 30000 } = {}) {
    if (!ffmpeg)
        return Promise.resolve(null);
    return new Promise((resolve) => {
        let settled = false;
        const finish = (v) => {
            if (!settled) {
                settled = true;
                resolve(v);
            }
        };
        let proc;
        try {
            proc = spawn(ffmpeg, [
                '-hide_banner',
                '-loglevel',
                'error',
                '-nostdin',
                '-i',
                'pipe:0',
                '-vf',
                `scale='min(${maxSide},iw)':-2`,
                '-frames:v',
                '1',
                '-q:v',
                '4',
                '-f',
                'image2',
                '-c:v',
                'mjpeg',
                'pipe:1',
            ], { windowsHide: true });
        }
        catch (error) {
            return finish(null);
        }
        const out = [];
        const timer = setTimeout(() => {
            try {
                proc.kill();
            }
            catch (error) { }
            finish(null);
        }, timeoutMs);
        proc.stdout.on('data', (d) => out.push(d));
        proc.stderr.on('data', () => { });
        proc.stdin.on('error', () => {
            clearTimeout(timer);
            try {
                proc.kill();
            }
            catch (error) { }
            finish(null);
        });
        proc.on('error', () => {
            clearTimeout(timer);
            finish(null);
        });
        proc.on('close', () => {
            clearTimeout(timer);
            const b = Buffer.concat(out);
            finish(b.length ? b : null);
        });
        try {
            proc.stdin.end(buf);
        }
        catch (error) {
            finish(null);
        }
    });
}
export async function imageToolBlock(dsh, buf, { ffmpegPath = '', maxSide = 1024, maxBytes = 500 * 1024, log = null, } = {}) {
    if (!dsh)
        return null;
    let data = buf;
    let mediaType = mimeOf(buf);
    if (buf.length > maxBytes || mediaType === 'image/gif') {
        const ffmpeg = findFfmpeg(ffmpegPath);
        let small = ffmpeg ? await shrinkImage(buf, maxSide, ffmpeg) : null;
        if (!small)
            small = await shrinkWithSharp(await findSharp(), buf, maxSide);
        if (!small || small.length > maxBytes) {
            log?.debug?.(`图片无法生成安全静态预览，工具结果里就不带图了`);
            return null;
        }
        log?.debug?.(`工具结果里的图缩到 ${Math.round(small.length / 1024)}KB（原 ${Math.round(buf.length / 1024)}KB）`);
        data = small;
        mediaType = 'image/jpeg';
    }
    const att = dsh.attachments || (typeof dsh.get === 'function' ? dsh.get('attachments') : null);
    if (!att || typeof att.admitPromptContent !== 'function')
        return null;
    try {
        const [block] = await att.admitPromptContent([
            { type: 'image', data: data.toString('base64'), mediaType },
        ]);
        if (block && block.type === 'image' && block.attachment) {
            const registered = { ...block };
            delete registered.data;
            return registered;
        }
        log?.debug?.('宿主没把图登记成附件块，工具结果里不带图');
    }
    catch (error) {
        log?.debug?.('图片的图登记成附件失败：', error.message);
    }
    return null;
}
