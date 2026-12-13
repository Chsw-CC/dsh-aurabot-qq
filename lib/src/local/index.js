var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { existsSync, mkdirSync, copyFileSync, lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync, rmSync, watchFile, unwatchFile, constants, } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dataDir } from "../core/store/index.js";
import { selfName } from "../persona/personas.js";
const TEMPLATES = fileURLToPath(new URL('./templates', import.meta.url));
const README = 'README-本地接口.md';
export const SLOTS = {
    song: {
        file: 'song-convert.mjs',
        source: 'audio/song-convert.mjs',
        title: '翻唱换声',
        timeoutMs: 20 * 60_000,
        example: '本地 RVC 或 so-vits-svc 模型',
    },
    tts: {
        file: 'tts.mjs',
        source: 'audio/tts.mjs',
        title: '语音合成',
        timeoutMs: 60_000,
        example: 'GPT-SoVITS（http://127.0.0.1:9880，参考音频在 D:/voices/ref.wav）',
    },
    image: {
        file: 'image.mjs',
        source: 'media/image.mjs',
        title: '生图',
        timeoutMs: 300_000,
        example: 'SD WebUI（http://127.0.0.1:7860）或 ComfyUI（http://127.0.0.1:8188）',
    },
    asr: {
        file: 'asr.mjs',
        source: 'audio/asr.mjs',
        title: '语音识别',
        timeoutMs: 60_000,
        example: 'FunASR / faster-whisper 的本地服务（http://127.0.0.1:8000）',
    },
    video: {
        file: 'video.mjs',
        source: 'media/video.mjs',
        title: '生视频',
        timeoutMs: 20 * 60_000,
        example: 'ComfyUI（http://127.0.0.1:8188）跑的视频工作流',
    },
};
export async function toImageBuffer(r) {
    if (Buffer.isBuffer(r))
        return r;
    if (r?.buffer && Buffer.isBuffer(r.buffer))
        return r.buffer;
    if (r?.base64)
        return Buffer.from(String(r.base64).replace(/^data:[^,]+,/, ''), 'base64');
    if (r?.file)
        return readFileSync(r.file);
    if (r?.url) {
        const res = await fetch(r.url, { signal: AbortSignal.timeout(60000) });
        if (!res.ok)
            throw new Error(`下载图片失败（HTTP ${res.status}）`);
        return Buffer.from(await res.arrayBuffer());
    }
    if (typeof r === 'string' && existsSync(r))
        return readFileSync(r);
    throw new Error('生图脚本没返回图片（要返回 Buffer，或 {buffer|file|base64|url}）');
}
export const fileOf = (r) => (typeof r === 'string' ? r : r?.file || r?.output || '');
export function createLocal({ getConfig, log }) {
    const definitions = new Map(Object.entries(SLOTS));
    const dir = () => dataDir('local');
    const outDir = () => dataDir('local', 'out');
    const pathOf = (slot) => {
        const spec = definitions.get(slot);
        if (!spec)
            throw Error('未知自定义脚本');
        return join(dir(), spec.file);
    };
    const last = {};
    const listeners = new Set();
    const changed = () => {
        for (const listener of listeners)
            listener();
    };
    const stat = (slot) => lstatSync(pathOf(slot), { throwIfNoEntry: false, bigint: true });
    const active = (slot) => definitions.has(slot) && stat(slot)?.isFile() === true;
    const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const fingerprints = new Map();
    function digest(slot) {
        const file = stat(slot);
        if (!file?.isFile())
            return '';
        const revision = [file.ino, file.mtimeNs, file.ctimeNs, file.size].join('-');
        const cached = fingerprints.get(slot);
        if (cached?.revision === revision)
            return cached.hash;
        try {
            const value = hash(readFileSync(pathOf(slot)));
            fingerprints.set(slot, { revision, hash: value });
            return value;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return '';
            throw error;
        }
    }
    function watch(listener) {
        listeners.add(listener);
        const paths = [...definitions.keys()].map(pathOf);
        for (const file of paths)
            watchFile(file, { persistent: false, interval: 500 }, listener);
        return () => {
            listeners.delete(listener);
            for (const file of paths)
                unwatchFile(file, listener);
        };
    }
    function install(slot, source, previousDigest = '') {
        const file = pathOf(slot);
        const spec = definitions.get(slot);
        mkdirSync(dir(), { recursive: true });
        const existing = stat(slot);
        const next = hash(source);
        if (existing) {
            if (!existing.isFile())
                throw Error('该路径不是常规脚本文件');
            const before = digest(slot);
            if (before === next)
                return next;
            if (before !== previousDigest &&
                before !== hash(readFileSync(resolve(TEMPLATES, spec.source))))
                throw Error('已有其他自定义脚本。如需替换，请先在自定义服务删除原脚本。');
            const tmp = file + '.' + randomUUID() + '.tmp';
            try {
                writeFileSync(tmp, source, { flag: 'wx' });
                if (digest(slot) !== before)
                    throw Error('脚本刚被修改，请刷新后重试');
                renameSync(tmp, file);
            }
            finally {
                rmSync(tmp, { force: true });
            }
        }
        else {
            writeFileSync(file, source, { flag: 'wx' });
        }
        delete last[slot];
        changed();
        return next;
    }
    function remove(slot, expected) {
        if (!expected || digest(slot) !== expected)
            return { ok: false, message: '脚本已变化或被删除，请刷新后重试' };
        unlinkSync(pathOf(slot));
        delete last[slot];
        changed();
        return { ok: true, message: '已删除此自定义脚本' };
    }
    const load = (slot) => {
        const file = stat(slot);
        if (!file?.isFile())
            throw Error('请先生成并配置本地脚本 ' + definitions.get(slot).file);
        return import(__rewriteRelativeImportExtension(pathToFileURL(pathOf(slot)).href +
            '?v=' +
            [file.ino, file.mtimeNs, file.ctimeNs, file.size].join('-')));
    };
    async function referenceLimit() {
        if (!active('image'))
            return 0;
        const mod = await load('image');
        if (mod.supportsImages === true)
            return Number.isInteger(mod.maxReferenceImages) && mod.maxReferenceImages > 0
                ? Math.min(8, mod.maxReferenceImages)
                : 8;
        return mod.supportsImage === true ? 1 : 0;
    }
    const supportsImage = async () => (await referenceLimit()) > 0;
    async function call(slot, args) {
        const spec = definitions.get(slot);
        const t = Date.now();
        const timeoutMs = slot === 'video'
            ? (Number(getConfig().local?.videoTimeoutMin) || 20) * 60_000
            : spec.timeoutMs;
        try {
            const mod = await load(slot);
            if (slot === 'image' &&
                args?.image &&
                mod.supportsImage !== true &&
                mod.supportsImages !== true)
                throw new Error('这个生图服务不支持参考图');
            if (slot === 'image' && args?.images?.length && mod.supportsImages !== true)
                throw Object.assign(new Error('这个生图服务仅支持单张参考图'), {
                    code: 'SINGLE_REFERENCE_ONLY',
                });
            if (slot === 'image' && mod.supportsImages === true && args?.image && !args.images)
                args = { ...args, images: [args.image] };
            const fn = mod.default || mod.run;
            if (typeof fn !== 'function')
                throw new Error(`${spec.file} 里没有 export default 的函数`);
            mkdirSync(outDir(), { recursive: true });
            const child = log.child ? log.child('local') : log;
            let timer;
            const result = await Promise.race([
                fn({ ...args, outDir: outDir(), log: child }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(`超过 ${Math.round(timeoutMs / 1000)} 秒没完成`)), timeoutMs);
                }),
            ]).finally(() => clearTimeout(timer));
            last[slot] = {
                ok: true,
                at: Date.now(),
                message: `用时 ${((Date.now() - t) / 1000).toFixed(1)} 秒`,
            };
            return result;
        }
        catch (error) {
            last[slot] = {
                ok: false,
                at: Date.now(),
                message: String(error.message || error).slice(0, 300),
            };
            const say = typeof log.warn === 'function' ? log : log.child('local');
            say.warn(`本地接口「${spec.title}」出错：`, last[slot].message);
            throw error;
        }
    }
    function template(slot) {
        mkdirSync(dir(), { recursive: true });
        if (!existsSync(join(dir(), README)))
            copyFileSync(join(TEMPLATES, README), join(dir(), README));
        const dest = pathOf(slot);
        if (existsSync(dest))
            return { ok: true, created: false, path: dest, message: '文件已经有了，没覆盖' };
        copyFileSync(resolve(TEMPLATES, definitions.get(slot).source), dest, constants.COPYFILE_EXCL);
        changed();
        return {
            ok: true,
            created: true,
            path: dest,
            message: '模板放好了，照里面的注释改，或者让 DSH 帮你改',
        };
    }
    function promptFor(slot) {
        const s = definitions.get(slot);
        return (`帮我修改 Aurabot（${selfName(getConfig())}）的本地接口脚本：${pathOf(slot)}\n` +
            `先读同一个文件夹里的「${README}」了解参数和返回值的约定，再把这个脚本改成调用我电脑上的${s.title}：\n` +
            `【这里写你用的是什么、地址、模型和关键参数，例如：${s.example}】\n` +
            '只改这一个脚本，不要动插件本身的代码；改完告诉我怎么测试。');
    }
    function status() {
        return [...definitions].map(([slot, s]) => ({
            slot,
            digest: digest(slot),
            title: s.title,
            file: s.file,
            path: pathOf(slot),
            exists: active(slot),
            enabled: active(slot),
            active: active(slot),
            last: last[slot] || null,
            prompt: promptFor(slot),
        }));
    }
    return {
        watch,
        install,
        remove,
        digest,
        has: (id) => definitions.has(id),
        active,
        call,
        supportsImage,
        referenceLimit,
        template,
        status,
        dir,
        pathOf,
    };
}
