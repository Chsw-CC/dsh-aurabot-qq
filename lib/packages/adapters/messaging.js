import { setInterval as interval } from 'node:timers/promises';
import { isAbsolute, extname } from 'node:path';
import { realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { fetchImage } from "../../src/core/net/index.js";
import { mimeOf } from "../../src/core/message/media/inspect.js";
import { Bot } from "../../src/core/bot/index.js";
import { normalize } from "../../src/core/message/element/element.js";
const localSource = (src) => isAbsolute(src) || /^file:/i.test(src);
async function readMediaSource(src, options) {
    const local = localSource(src);
    let source = src.replace(/^data:[\w.+/-]+;base64,/i, 'base64://');
    if (local) {
        const path = /^file:/i.test(src) ? fileURLToPath(src) : src;
        if (/^(?:\\\\|\/\/)/.test(path))
            throw Error('仅支持本机媒体文件');
        source = await realpath(path);
        if (/^(?:\\\\|\/\/)/.test(source) || !(await stat(source)).isFile())
            throw Error('媒体路径必须是本机常规文件');
    }
    return fetchImage(source, { maxBytes: 50 * 1024 * 1024, ...options, allowLocal: local });
}
export async function readImageSource(src, options = {}) {
    const bytes = await readMediaSource(src, options);
    if (localSource(src) && !mimeOf(bytes).startsWith('image/'))
        throw Error('无法识别本机图片格式');
    return bytes;
}
export async function mediaBlob(src, signal, kind = 'image') {
    const bytes = kind === 'image'
        ? await readImageSource(src, { signal })
        : await readMediaSource(src, { signal });
    const extension = extname(src).slice(1).toLowerCase();
    const localType = localSource(src) &&
        {
            mp3: 'audio/mpeg',
            m4a: 'audio/mp4',
            wav: 'audio/wav',
            ogg: 'audio/ogg',
            flac: 'audio/flac',
            mp4: 'video/mp4',
            webm: kind === 'audio' ? 'audio/webm' : 'video/webm',
        }[extension];
    const hint = /^data:([\w./+-]+);base64,/i.exec(src)?.[1];
    return new Blob([Uint8Array.from(bytes)], { type: hint || localType || mimeOf(bytes) });
}
export function fallback(e) {
    return String(e.attrs.content ||
        e.attrs.text ||
        e.attrs.alt ||
        e.children?.map(fallback).join('') ||
        (['voice', 'audio'].includes(e.type)
            ? '[语音]'
            : e.type === 'at'
                ? '@' + (e.attrs.name || e.attrs.id)
                : e.type === 'text'
                    ? ''
                    : '[' + e.type + ']'));
}
export class MessagingBot extends Bot {
    status = 'online';
    platform;
    id;
    selfId;
    nickname;
    capabilities;
    transmit;
    constructor(platform, id, selfId, nickname, capabilities, transmit) {
        super();
        this.platform = platform;
        this.id = id;
        this.selfId = selfId;
        this.nickname = nickname;
        this.capabilities = capabilities;
        this.transmit = transmit;
    }
    get user() {
        return { id: this.selfId, name: this.nickname, isBot: true };
    }
    async getSelf() {
        return this.user;
    }
    supports(cap) {
        return this.capabilities.includes(cap) || Object.hasOwn(this.replyElements ?? {}, cap);
    }
    sendMessage(channel, content, options) {
        return this.transmit(channel, false, normalize(content), options);
    }
    sendPrivateMessage(user, content, options) {
        return this.transmit(user, true, normalize(content), options);
    }
}
export async function subscribe(signal, bot, url, opened, message, status, timeout = 20000, retryLimit = 30000, heartbeat, initialNodes = 1, handshakeTimeout = timeout) {
    let socket;
    let stopped = false;
    let established = false;
    let retry;
    let backoff = 1000;
    const stop = () => {
        stopped = true;
        clearTimeout(retry);
        socket?.close();
    };
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    await new Promise((resolve, reject) => {
        function connect() {
            const ws = (socket = new WebSocket(url()));
            ws.binaryType = 'arraybuffer';
            let active = false;
            let reason;
            let timer = setTimeout(() => ws.close(), handshakeTimeout);
            const beat = new AbortController();
            async function keepAlive() {
                try {
                    for await (const _ of interval(30000, undefined, { signal: beat.signal })) {
                        if (active && ws.readyState === 1)
                            heartbeat(ws);
                    }
                }
                catch {
                    if (!beat.signal.aborted)
                        ws.close();
                }
            }
            if (heartbeat)
                void keepAlive();
            const ready = () => {
                if (active || stopped)
                    return;
                clearTimeout(timer);
                active = established = true;
                backoff = 1000;
                bot.status = 'online';
                status();
                resolve();
            };
            ws.onopen = () => {
                clearTimeout(timer);
                timer = setTimeout(() => ws.close(), timeout);
                try {
                    opened(ws, ready);
                }
                catch {
                    ws.close();
                }
            };
            ws.onmessage = (e) => {
                if (!stopped)
                    try {
                        message(e.data, ready);
                    }
                    catch (error) {
                        reason = error instanceof Error ? error.message : '平台消息解码失败';
                        ws.close();
                    }
            };
            ws.onerror = () => ws.close();
            ws.onclose = () => {
                clearTimeout(timer);
                beat.abort();
                bot.status = reason ? 'error' : 'offline';
                status();
                if (!established && !reason && !stopped && --initialNodes > 0) {
                    connect();
                    return;
                }
                if (!established) {
                    signal.removeEventListener('abort', stop);
                    reject(Error(reason || bot.platform + ' 连接或登录失败'));
                    return;
                }
                if (!stopped && !reason) {
                    retry = setTimeout(connect, backoff);
                    backoff = Math.min(backoff * 2, retryLimit);
                }
            };
        }
        connect();
    });
    return (data) => {
        if (socket.readyState !== 1 || bot.status !== 'online')
            throw Error('机器人未连接');
        socket.send(data);
    };
}
