import { setTimeout as delay, setInterval as ticks } from 'node:timers/promises';
import WebSocket from 'ws';
import { Internal } from "./protocol/internal.js";
import { parameters } from "./protocol/arguments.js";
import { logScope } from "./protocol/support.js";
import { parseResponse } from "./comments.js";
const origin = 'https://api.bilibili.com';
export function biliNative({ uid, csrf, cookie, signal, deadline, sign, comments, dataDir, runtime, }) {
    const official = new Set(['api.bilibili.com', 'api.live.bilibili.com', 'live-trace.bilibili.com']);
    async function http(method, path, body, options) {
        const url = new URL(path);
        const authenticated = official.has(url.hostname);
        if (url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.port ||
            (!authenticated && url.hostname !== 'api.xingzhige.com'))
            throw Error('无效的平台 API 地址');
        for (const [key, value] of Object.entries(options?.params || {}))
            if (value != null)
                url.searchParams.set(key, String(value));
        const headers = new Headers(options?.headers);
        if (authenticated) {
            headers.set('Cookie', cookie);
            if (!headers.has('Referer'))
                headers.set('Referer', 'https://www.bilibili.com/');
        }
        if (body && !(body instanceof URLSearchParams)) {
            if (headers.get('content-type')?.includes('application/json'))
                body = JSON.stringify(body);
            else
                body = new URLSearchParams(body);
        }
        const res = await fetch(url, { method, headers, body, redirect: 'error', signal: deadline() });
        if (!res.ok)
            throw Error('平台 HTTP ' + res.status);
        return parseResponse(await res.text());
    }
    async function get(path, params, signed = false) {
        const payload = signed ? { ...params, ...(await sign(params)) } : params;
        const res = await http('GET', path, undefined, { params: payload });
        if (res.code !== 0)
            throw Error('平台 API ' + res.code);
        return res.data;
    }
    const endpoints = {
        search: {
            all: (params) => get(origin + '/x/web-interface/wbi/search/all/v2', params, true),
            type: (params) => get(origin + '/x/web-interface/wbi/search/type', params, true),
        },
        user: {
            getUserInfo: (mid) => get(origin + '/x/space/wbi/acc/info', { mid }, true),
            space: (host_mid, offset) => get(origin + '/x/polymer/web-dynamic/v1/feed/space', { host_mid, offset }),
        },
        video: { info: (params) => get(origin + '/x/web-interface/view', params) },
        live: {
            getRoomInfo: (room_id) => get('https://api.live.bilibili.com/room/v1/Room/get_info', { room_id }),
        },
    };
    const cleanup = new Set();
    function schedule(fn, ms, once = false) {
        const controller = new AbortController();
        const off = () => {
            controller.abort();
            cleanup.delete(off);
        };
        cleanup.add(off);
        const timerSignal = AbortSignal.any([signal, controller.signal]);
        async function run() {
            try {
                for await (const _ of ticks(ms, undefined, { signal: timerSignal })) {
                    try {
                        await fn();
                    }
                    catch {
                        runtime.log?.('哔哩哔哩定时查询失败');
                    }
                    if (once)
                        break;
                }
            }
            catch (error) {
                if (!timerSignal.aborted)
                    throw error;
            }
            finally {
                off();
            }
        }
        void run();
        return off;
    }
    const ctx = {
        dataDir,
        scope: {
            get isActive() {
                return !signal.aborted;
            },
        },
        emit: (name, data) => runtime.emitEvent?.(name, data),
        sleep: (ms) => delay(ms, undefined, { signal }),
        setInterval: schedule,
        setTimeout: (fn, ms) => schedule(fn, ms, true),
        http: {
            ws(path) {
                const url = new URL(path);
                if (url.protocol !== 'wss:' ||
                    (!url.hostname.endsWith('.bilibili.com') && !url.hostname.endsWith('.bilivideo.com')))
                    throw Error('无效的弹幕服务器');
                const ws = new WebSocket(url, { maxPayload: 16 * 1024 * 1024 });
                ws.binaryType = 'arraybuffer';
                return ws;
            },
        },
    };
    const native = new Internal({
        ctx,
        selfId: uid,
        comments,
        addCleanup: (fn) => cleanup.add(fn),
        http: {
            biliJct: csrf,
            get isDisposed() {
                return signal.aborted;
            },
            getBiliJct: () => csrf,
            getRenmuClient: () => endpoints,
            getWbiSignature: sign,
            http: {
                get: (p, o) => http('GET', p, undefined, o),
                post: (p, body, o) => http('POST', p, body, o),
            },
        },
    }, ctx);
    signal.addEventListener('abort', () => {
        for (const off of cleanup)
            off();
        cleanup.clear();
    }, { once: true });
    return (action, params = {}) => {
        signal.throwIfAborted();
        if (!Object.hasOwn(parameters, action))
            throw Error('未知的哔哩哔哩 API ' + action);
        return logScope.run(runtime.log, () => native[action](...parameters[action].map((name) => params[name])));
    };
}
