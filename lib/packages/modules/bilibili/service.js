import { rmSync } from 'node:fs';
import { createFeedMonitor } from "./feed.js";
import { openAccount } from "./client.js";
import { accountFile, listAccounts, readSession } from "./session.js";
export function createBilibiliService(ctx, directory) {
    function credentials(uid) {
        const cookie = readSession(accountFile(uid, directory));
        if (!cookie)
            throw Error('未找到哔哩哔哩登录缓存，请重新扫码');
        return cookie;
    }
    const accountStops = new Map();
    function accountSignal(uid) {
        let stop = accountStops.get(uid);
        if (!stop) {
            stop = new AbortController();
            accountStops.set(uid, stop);
        }
        return stop.signal;
    }
    function connect(uid, signal, timeout = 10000) {
        const cookie = credentials(uid);
        return openAccount(uid, cookie, AbortSignal.any([ctx.signal, accountSignal(uid), signal]), timeout);
    }
    async function open(uid, cookie, signal) {
        const api = await openAccount(uid, cookie, signal, 10000);
        signal.throwIfAborted();
        let native;
        function call(action, params) {
            signal.throwIfAborted();
            native ??= api.native({
                dataDir: ctx.dataDir('api'),
                runtime: {
                    emitEvent: (event, data) => ctx.emit(event, data),
                    log: (message) => ctx.logger.debug(message),
                },
                comments: {
                    stopPolling() { },
                },
            });
            return native(action, params);
        }
        return { api, call };
    }
    const sessions = new Map();
    function client(uid) {
        ctx.signal.throwIfAborted();
        const cookie = credentials(uid);
        const previous = sessions.get(uid);
        if (previous?.cookie === cookie)
            return previous.pending;
        previous?.stop.abort();
        const stop = new AbortController();
        const pending = open(uid, cookie, AbortSignal.any([ctx.signal, accountSignal(uid), stop.signal])).catch((error) => {
            if (sessions.get(uid)?.stop === stop)
                sessions.delete(uid);
            stop.abort();
            throw error;
        });
        sessions.set(uid, { cookie, stop, pending });
        return pending;
    }
    const monitor = createFeedMonitor(ctx, async (uid, baseline, offset) => {
        const { api } = await client(uid);
        return api.feed(baseline, offset);
    });
    const service = {
        accounts: () => listAccounts(directory),
        account(uid) {
            return {
                dynamics: {
                    watch: () => monitor.watch(uid),
                    async remove(dynamicId) {
                        return (await client(uid)).api.dynamics.remove(dynamicId);
                    },
                    async publish(input) {
                        return (await client(uid)).api.dynamics.publish(input);
                    },
                },
                videos: {
                    async submit(input) {
                        return (await client(uid)).api.videos.submit(input);
                    },
                },
                messages: {
                    async sendText(to, text) {
                        return (await client(uid)).api.messages.sendText(to, text);
                    },
                    async sendImage(to, blob) {
                        return (await client(uid)).api.messages.sendImage(to, blob);
                    },
                    async recall(to, messageId) {
                        return (await client(uid)).api.messages.recall(to, messageId);
                    },
                },
                comments: {
                    async create(input) {
                        return (await client(uid)).api.comments.create(input);
                    },
                    async reply(input) {
                        return (await client(uid)).api.comments.reply(input);
                    },
                },
                async internal(action, params = {}) {
                    if ([
                        'startCommentPolling',
                        'stopCommentPolling',
                        'isCommentPollingActive',
                        'sendComment',
                    ].includes(action))
                        throw Error('聊天评论路由由适配器管理，主动发评论请使用 comments.create 或 comments.reply');
                    return (await client(uid)).call(action, params);
                },
            };
        },
    };
    function forget(uid) {
        rmSync(accountFile(uid, directory), { force: true });
        accountStops.get(uid)?.abort();
        accountStops.delete(uid);
        sessions.delete(uid);
        monitor.reset(uid);
    }
    return { ...service, connect, forget };
}
