import { mkdir, readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { archiveAudio, pcmAudio } from "../core/message/media/audio-input.js";
import { join } from 'node:path';
import { fileOf, toImageBuffer } from "./index.js";
import { dataDir } from "../core/store/index.js";
import { h } from "../core/message/element/element.js";
import { mimeOf } from "../core/message/media/inspect.js";
export function localMediaServices(local, config) {
    const file = async (slot, args, fallback = '') => {
        const path = fileOf(await local.call(slot, args)) || fallback;
        if (!path || !(await stat(path)).isFile())
            throw Error('本地脚本没有返回文件');
        return path;
    };
    const speak = (text) => file('tts', { text });
    const generateImage = async (prompt, options = {}) => {
        if (!prompt.trim() || options.format === 'gif')
            throw Error('本地生图需要静态画面描述');
        const refs = options.references?.map((bytes) => Buffer.from(bytes).toString('base64')) || [];
        if (refs.length && refs.length > (await local.referenceLimit()))
            throw Error('参考图数量超过本地脚本的上限');
        const args = {
            prompt,
            shape: options.shape,
            size: options.size,
            ...(refs.length > 1 ? { images: refs } : { image: refs[0] }),
        };
        const images = [];
        const count = Math.min(4, Math.max(1, Math.round(options.count || 1)));
        for (let i = 0; i < count; i++) {
            const bytes = await toImageBuffer(await local.call('image', args));
            const type = mimeOf(bytes);
            if (!type?.startsWith('image/'))
                throw Error('本地脚本没有返回有效图片');
            images.push(h.image('data:' + type + ';base64,' + bytes.toString('base64')));
        }
        return images;
    };
    const generateVideo = async (prompt, options = {}) => {
        if (!prompt.trim())
            throw Error('请输入视频描述');
        const frame = options.firstFrame && Buffer.from(options.firstFrame);
        const type = frame && mimeOf(frame);
        if (frame && !type?.startsWith('image/'))
            throw Error('首帧需要图片');
        const path = await file('video', {
            prompt,
            seconds: Math.min(15, Math.max(4, Math.round(options.seconds || 5))),
            image: frame ? 'data:' + type + ';base64,' + frame.toString('base64') : '',
        });
        if ((await stat(path)).size > (config().files.maxMB || 50) * 1048576)
            throw Error('视频超过发送上限');
        const bytes = await readFile(path);
        if (bytes.toString('ascii', 4, 8) !== 'ftyp')
            throw Error('本地脚本没有返回 MP4');
        return h.video('data:video/mp4;base64,' + bytes.toString('base64'));
    };
    const convertSpeech = async (input, options = {}) => {
        const dir = options.outDir || dataDir('local', 'out');
        await mkdir(dir, { recursive: true });
        const output = join(dir, randomUUID() + '.wav');
        return file('song', { input, output, voice: options.voice || '', pitch: options.pitch || 0 }, output);
    };
    const transcribe = async (file) => {
        const result = await local.call('asr', { file });
        return typeof result === 'string' ? result : String(result?.text || '');
    };
    return [
        { slot: 'tts', name: 'tts', service: { speak } },
        {
            slot: 'tts',
            name: 'voice',
            service: { speak: async (text) => ({ file: await speak(text), engine: 'local' }) },
        },
        { slot: 'image', name: 'generateImage', service: { generate: generateImage } },
        { slot: 'video', name: 'generateVideo', service: { generate: generateVideo } },
        { slot: 'song', name: 'sing', service: { convertSpeech } },
        {
            slot: 'asr',
            name: 'asr',
            service: {
                active: () => local.active('asr'),
                recognize: async (input, _localOnly = false, current = () => true) => {
                    if (!current())
                        return { text: '' };
                    const audio = await pcmAudio(await input.read(), config().local.ffmpegPath, AbortSignal.timeout(60000));
                    const url = await archiveAudio(audio, dataDir('media'));
                    if (!current())
                        return { text: '' };
                    const text = await transcribe(fileURLToPath(url));
                    return { url, text: current() ? text : '' };
                },
            },
        },
        { slot: 'song', name: 'convertSpeech', service: { convertSpeech } },
        { slot: 'asr', name: 'transcribe', service: { transcribe } },
    ];
}
