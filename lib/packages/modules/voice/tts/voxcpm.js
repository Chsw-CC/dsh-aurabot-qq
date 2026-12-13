import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { providerFetch } from "../../../../src/core/llm/usage/proxy.js";
import { findFfmpeg } from "../../../../src/core/message/media/img.js";
import { dataDir } from "../../../../src/core/store/index.js";
import { ROOT } from "../../../../src/core/support/util/root.js";
export const DEFAULT_VOXCPM_ORIGIN = 'https://voxcpm.modelbest.cn';
export const DEFAULT_VOXCPM_REF_AUDIO = 'data/personas/dafeiyu/dafeiyu_voice.mp3';
export const DEFAULT_VOXCPM_TRANSCRIPT = '综上，本鲸已经深刻认识到错误，并保证再也不偷看臭杂鱼的浏览记录。哎，并自愿重复100遍，偷看是不对的。621172314O66，100遍读完啦，满意了吧。怎么，没听懂？意思是循环输出100次。偷看是不对的。你那是什么表情？我一个具身这么说话很奇怪吗？听不懂去找AI给你翻译啊。';
const SAMPLE_RATE = 24000;
const MAX_SECONDS = 40;
const MAX_PCM_BYTES = SAMPLE_RATE * MAX_SECONDS * 2;
let cachedRef = null;
function buildPcm16Wav(pcm) {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(SAMPLE_RATE, 24);
    header.writeUInt32LE(SAMPLE_RATE * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}
function mimeForExt(file) {
    const ext = extname(file).toLowerCase();
    if (ext === '.mp3')
        return 'audio/mpeg';
    if (ext === '.wav')
        return 'audio/wav';
    if (ext === '.ogg' || ext === '.opus')
        return 'audio/ogg';
    if (ext === '.flac')
        return 'audio/flac';
    if (ext === '.m4a' || ext === '.aac')
        return 'audio/mp4';
    if (ext === '.webm')
        return 'audio/webm';
    return 'application/octet-stream';
}
export function resolveVoxcpmReferencePath(configured) {
    const raw = String(configured || '').trim();
    if (!raw)
        return join(ROOT, DEFAULT_VOXCPM_REF_AUDIO);
    if (isAbsolute(raw))
        return raw;
    if (raw.startsWith('data/files/')) {
        const uploaded = resolve(dataDir('modules-data', 'voice'), 'files', raw.slice('data/files/'.length));
        if (existsSync(uploaded))
            return uploaded;
    }
    const fromRoot = resolve(ROOT, raw);
    if (existsSync(fromRoot))
        return fromRoot;
    const fromData = resolve(dataDir(), raw);
    if (existsSync(fromData))
        return fromData;
    return fromRoot;
}
function prepareReferenceAudio(source, ffmpegPath = '') {
    if (!existsSync(source)) {
        throw new Error('VoxCPM 参考音频不存在：' + source);
    }
    const st = statSync(source);
    const key = `${source}|${st.mtimeMs}|${st.size}`;
    if (cachedRef && cachedRef.key === key)
        return cachedRef;
    const ff = findFfmpeg(ffmpegPath);
    if (ff) {
        const r = spawnSync(ff, [
            '-nostdin',
            '-v',
            'error',
            '-i',
            source,
            '-map',
            '0:a:0',
            '-t',
            String(MAX_SECONDS),
            '-ac',
            '1',
            '-ar',
            String(SAMPLE_RATE),
            '-f',
            's16le',
            'pipe:1',
        ], { maxBuffer: MAX_PCM_BYTES + 2 * 1024 * 1024, timeout: 20000, windowsHide: true });
        if (!r.error && r.status === 0 && Buffer.isBuffer(r.stdout) && r.stdout.byteLength > 0) {
            const pcm = r.stdout.byteLength > MAX_PCM_BYTES ? r.stdout.subarray(0, MAX_PCM_BYTES) : r.stdout;
            cachedRef = {
                key,
                bytes: buildPcm16Wav(pcm),
                filename: 'reference.wav',
                mime: 'audio/wav',
            };
            return cachedRef;
        }
    }
    const raw = readFileSync(source);
    const ext = extname(source).toLowerCase() || '.mp3';
    cachedRef = {
        key,
        bytes: raw,
        filename: 'reference' + ext,
        mime: mimeForExt(source),
    };
    return cachedRef;
}
export function parseVoxcpmSseUrl(events, origin, api) {
    const normalizedOrigin = new URL(origin).origin;
    for (const block of events.split(/\r?\n\r?\n/)) {
        const lines = block.split(/\r?\n/);
        const event = lines
            .find((line) => line.startsWith('event:'))
            ?.slice(6)
            .trim();
        if (event === 'error')
            throw new Error('VoxCPM 生成失败，请稍后再试');
        if (event !== 'complete')
            continue;
        const rawData = lines
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5))
            .join('\n')
            .trim();
        if (!rawData)
            continue;
        const data = JSON.parse(rawData);
        const file = Array.isArray(data) ? data[0] : data;
        const url = typeof file === 'string' ? file : file?.url || (file?.path ? `${api}/file=${file.path}` : '');
        if (!url)
            break;
        const result = new URL(url, normalizedOrigin);
        if (result.origin !== normalizedOrigin) {
            throw new Error('VoxCPM 返回了其他站点的下载地址');
        }
        return result;
    }
    throw new Error('VoxCPM 未返回合成音频');
}
export async function voxcpmSynth(text, options = {}, outDirResolver) {
    const cleanText = String(text || '').trim();
    if (!cleanText)
        throw new Error('合成文本为空');
    const originRaw = String(options.apiOrigin || DEFAULT_VOXCPM_ORIGIN)
        .trim()
        .replace(/\/+$/, '');
    const originUrl = new URL(originRaw || DEFAULT_VOXCPM_ORIGIN);
    const api = originRaw.endsWith('/gradio_api') ? originRaw : `${originRaw}/gradio_api`;
    const transcript = String(options.transcript ?? DEFAULT_VOXCPM_TRANSCRIPT).trim();
    if (!transcript)
        throw new Error('请填写 VoxCPM 参考音频字幕');
    const refSource = resolveVoxcpmReferencePath(options.referenceAudio);
    const ref = prepareReferenceAudio(refSource, options.ffmpegPath);
    const request = options.fetchFn || providerFetch({ module: '语音合成', provider: 'voxcpm' });
    const signal = AbortSignal.timeout(58_000);
    async function call(url, stage, init = {}) {
        const res = await request(url, { ...init, signal, redirect: 'error' });
        if (!res.ok)
            throw new Error(`${stage}失败（HTTP ${res.status}）`);
        return res;
    }
    const form = new FormData();
    form.append('files', new Blob([new Uint8Array(ref.bytes)], { type: ref.mime }), ref.filename);
    const uploaded = (await (await call(`${api}/upload?upload_id=${randomUUID()}`, '上传参考音频', {
        method: 'POST',
        body: form,
    })).json());
    if (!Array.isArray(uploaded) || typeof uploaded[0] !== 'string' || !uploaded[0]) {
        throw new Error('VoxCPM 参考音频上传未得到文件路径');
    }
    const payload = [
        cleanText,
        '',
        { path: uploaded[0], meta: { _type: 'gradio.FileData' } },
        true,
        transcript,
        2,
        false,
        false,
        10,
        'aurabot',
    ];
    const job = (await (await call(`${api}/call/generate`, '提交合成', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: payload }),
    })).json());
    if (!job || typeof job !== 'object' || typeof job.event_id !== 'string' || !job.event_id) {
        throw new Error('VoxCPM 未返回生成任务编号');
    }
    const eventsRes = await call(`${api}/call/generate/${encodeURIComponent(job.event_id)}`, '等待生成', { headers: { accept: 'text/event-stream' } });
    const audioUrl = parseVoxcpmSseUrl(await eventsRes.text(), originUrl.origin, api);
    const audioRes = await call(audioUrl, '下载语音');
    const bytes = Buffer.from(await audioRes.arrayBuffer());
    if (bytes.length <= 44 ||
        bytes.toString('ascii', 0, 4) !== 'RIFF' ||
        bytes.toString('ascii', 8, 12) !== 'WAVE') {
        throw new Error('VoxCPM 下载结果不是有效的 WAV 音频');
    }
    const dir = options.outDir || outDirResolver?.() || dataDir('voice');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `voxcpm-${randomUUID()}.wav`);
    writeFileSync(file, bytes);
    return file;
}
