import { sandboxAdapterId } from "../sandbox.js";
import { loginSnapshot, rememberBotUser } from "../instance/protocol.js";
import { redact } from "../../support/log/redact.js";
import { startAdapter } from "./contract.js";
import { botKey, findBot } from "../instance/registry.js";
export class AdapterRegistry {
    deps;
    entries = new Map();
    connecting = new Map();
    failures = new Map();
    lifetime = new AbortController();
    listeners = new Set();
    constructor(deps) {
        this.deps = deps;
    }
    async start(spec, config, owner, instance, scoped = false) {
        const resolved = spec?.resolvePlatform?.(config);
        const platform = String(resolved || spec?.platform || '').trim();
        if (!platform)
            throw new Error('适配器要声明 platform');
        const signal = owner ? AbortSignal.any([owner, this.lifetime.signal]) : this.lifetime.signal;
        signal.throwIfAborted();
        const pending = [];
        let entry;
        let closed = false;
        const deliver = (action) => {
            if (closed || signal.aborted)
                return;
            if (!entry) {
                if (pending.length < 100)
                    pending.push(action);
                return;
            }
            if (this.entries.get(botKey(platform, entry.bot.id)) === entry)
                action(entry.bot);
        };
        let lastLogin;
        let metadata = {};
        let upstreamRemoved = false;
        let initialLogin;
        let profileRevision = 0;
        const applyLogin = (resource) => {
            if (!resource || !entry || (resource.user?.id && resource.user.id !== entry.bot.selfId))
                return;
            if (resource.sn != null)
                metadata.sn = resource.sn;
            if (resource.features)
                metadata.features = [...resource.features];
            if (resource.adapter)
                metadata.adapter = resource.adapter;
            if (resource.user) {
                profileRevision++;
                rememberBotUser(entry.bot, resource.user);
            }
        };
        const announce = (removed = false) => {
            if (!entry)
                return;
            const login = { ...metadata, ...loginSnapshot(entry.bot) };
            if (removed) {
                if (!lastLogin)
                    return;
                const previous = lastLogin;
                lastLogin = undefined;
                this.deps.onLogin?.('login-removed', entry.bot, { ...previous, status: 0 });
            }
            else if (!upstreamRemoved && JSON.stringify(login) !== JSON.stringify(lastLogin)) {
                const event = lastLogin ? 'login-updated' : 'login-added';
                lastLogin = login;
                this.deps.onLogin?.(event, entry.bot, structuredClone(login));
            }
        };
        const runtime = {
            signal,
            platform,
            log: this.deps.log,
            speak: this.deps.speak,
            emitMessage: (message) => deliver((bot) => this.deps.onMessage?.(bot, message)),
            emitEvent: (event, payload) => {
                const lifecycle = event === 'login-added' || event === 'login-updated' || event === 'login-removed';
                const resource = lifecycle ? payload?.login : undefined;
                if (!entry && event === 'login-added')
                    initialLogin ??= resource;
                deliver((bot) => {
                    if (lifecycle) {
                        upstreamRemoved = event === 'login-removed';
                        applyLogin(resource);
                        announce(upstreamRemoved);
                    }
                    this.deps.onEvent?.(platform, event, payload, bot);
                });
            },
        };
        const attempt = Symbol();
        if (instance) {
            this.failures.delete(instance);
            this.connecting.set(attempt, { instance, platform, signal });
        }
        const refreshProfile = () => {
            const current = entry;
            const revision = ++profileRevision;
            if (!current || current.bot.status !== 'online')
                return;
            void Promise.resolve()
                .then(() => current.bot.getSelf())
                .then((user) => {
                if (closed ||
                    revision !== profileRevision ||
                    signal.aborted ||
                    !user ||
                    upstreamRemoved ||
                    this.entries.get(botKey(platform, current.bot.id)) !== current)
                    return;
                if (user.id !== current.bot.selfId)
                    return;
                announce();
                this.changed();
            })
                .catch(() => { });
        };
        const instanceIdentity = scoped || (platform === 'sandbox' && instance !== sandboxAdapterId);
        const wrapBot = this.deps.wrapBot;
        const connection = await startAdapter(this.deps.bots, spec, config, runtime, {
            platform,
            wrapBot: wrapBot && ((bot, spec) => wrapBot(bot, spec, instanceIdentity ? instance : undefined)),
            active: () => !signal.aborted,
            statusChanged: (reason) => {
                if (!entry)
                    return;
                announce();
                refreshProfile();
                entry.reason = reason ? redact(reason).slice(0, 400) : undefined;
                this.changed();
            },
        })
            .catch((error) => {
            if (instance && !signal.aborted) {
                this.deps.log('适配器 ' + instance + ' 连接失败：' + redact(error?.message ?? error).slice(0, 400));
                const failure = {
                    instance,
                    platform,
                    id: '',
                    selfId: '',
                    status: 'error',
                    reason: '连接失败，请查看适配器日志',
                };
                this.failures.set(instance, failure);
                signal.addEventListener('abort', () => {
                    if (this.failures.get(instance) === failure)
                        this.failures.delete(instance);
                }, { once: true });
            }
            throw error;
        })
            .finally(() => this.connecting.delete(attempt));
        const bot = connection.bot;
        if (signal.aborted) {
            await connection.dispose();
            throw new Error(`适配器 ${platform} 已停止`);
        }
        const key = botKey(platform, bot.id);
        const previous = this.entries.get(key);
        const handle = {
            bot,
            dispose: async () => {
                if (closed)
                    return;
                closed = true;
                if (this.entries.get(key) === entry) {
                    announce(true);
                    this.entries.delete(key);
                    this.changed();
                }
                await connection.dispose();
            },
        };
        previous?.announce(true);
        entry = {
            announce,
            platform,
            bot,
            instance,
            handle,
            name: spec.name || platform,
            startedAt: Date.now(),
        };
        this.entries.set(key, entry);
        applyLogin(initialLogin);
        announce();
        refreshProfile();
        this.changed();
        try {
            for (const action of pending.splice(0))
                deliver(action);
        }
        catch (error) {
            await handle.dispose();
            throw error;
        }
        finally {
            await previous?.handle?.dispose();
        }
        return handle;
    }
    list() {
        return [...this.entries.values()].map((entry) => ({
            platform: entry.platform,
            name: entry.name,
            id: entry.bot.id,
            selfId: String(entry.bot.selfId || ''),
            status: entry.bot.status,
        }));
    }
    instanceOf(platform, botId) {
        return this.entries.get(botKey(platform, botId))?.instance;
    }
    connections() {
        const online = [...this.entries.values()].map(({ instance, platform, bot, reason }) => {
            const user = bot.user;
            return {
                nickname: user?.nick || user?.name,
                avatar: user?.avatar,
                nativeActions: bot.nativeActions,
                protocol: bot.protocol,
                instance: instance || '',
                platform,
                id: bot.id,
                selfId: bot.selfId,
                status: bot.status,
                ...(reason && { reason }),
            };
        });
        const pending = [...this.connecting.values()]
            .filter((row) => !row.signal.aborted)
            .map(({ instance, platform }) => ({
            instance,
            platform,
            id: '',
            selfId: '',
            status: 'connecting',
        }));
        return [...online, ...pending, ...this.failures.values()];
    }
    get(id, platform) {
        if (platform !== undefined)
            return this.entries.get(botKey(platform, id))?.bot;
        return findBot(Array.from(this.entries.values(), (entry) => entry.bot), id);
    }
    onChange(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    async stopAll() {
        this.lifetime.abort();
        this.lifetime = new AbortController();
        const handles = [...this.entries.values()].map((entry) => entry.handle);
        for (const handle of handles)
            await handle.dispose().catch(() => { });
    }
    changed() {
        for (const listener of this.listeners) {
            try {
                listener();
            }
            catch { }
        }
    }
}
