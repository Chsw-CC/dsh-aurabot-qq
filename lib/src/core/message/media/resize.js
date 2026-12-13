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
export async function shrinkWithSharp(sharp, buf, maxSide, crop) {
    if (typeof sharp !== 'function')
        return null;
    try {
        const image = sharp(buf, { limitInputPixels: 128_000_000 });
        if (crop)
            image.extract(crop);
        const pipeline = image
            .rotate()
            .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
        const out = await pipeline.flatten({ background: '#fff' }).jpeg({ quality: 82 }).toBuffer();
        return Buffer.isBuffer(out) && out.length ? out : null;
    }
    catch (error) {
        return null;
    }
}
export function shrinkImage(buf, maxSide, ffmpeg, { timeoutMs = 30000, crop } = {}) {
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
                [
                    crop && `crop=${crop.width}:${crop.height}:${crop.left}:${crop.top}:exact=1`,
                    `scale='min(${maxSide},iw)':'min(${maxSide},ih)':force_original_aspect_ratio=decrease`,
                ]
                    .filter(Boolean)
                    .join(','),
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
        proc.stdin.on('error', (error) => {
            if (error.code === 'EPIPE')
                return;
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
        proc.on('close', (code) => {
            clearTimeout(timer);
            const b = Buffer.concat(out);
            finish(code === 0 && b.length ? b : null);
        });
        try {
            proc.stdin.end(buf);
        }
        catch (error) {
            finish(null);
        }
    });
}
