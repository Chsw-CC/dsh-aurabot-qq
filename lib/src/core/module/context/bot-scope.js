import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { botKey } from "../../bot/instance/registry.js";
import { resolveBotRef } from "../../config/bot-overrides.js";
const activeBotStorage = new AsyncLocalStorage();
export function currentBotRef() {
    return activeBotStorage.getStore();
}
export function withActiveBot(bot, fn) {
    const ref = resolveBotRef(bot);
    if (!ref)
        return fn();
    return activeBotStorage.run(ref, fn);
}
function safeSegment(value) {
    const cleaned = String(value || '_default').trim();
    if (!cleaned)
        return '_default';
    return cleaned.replace(/[^a-zA-Z0-9._-]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
}
export function createBotScopeManager(options) {
    const scopes = new Map();
    let pluginDisposed = false;
    function resolveTarget(bot) {
        const ref = resolveBotRef(bot);
        if (ref) {
            const adapterInstance = ref.adapterInstance ?? options.adapterInstanceOf?.(ref.platform, ref.botId);
            return { ...ref, ...(adapterInstance ? { adapterInstance } : {}) };
        }
        return {
            platform: '_default',
            botId: '_default',
            key: botKey('_default', '_default'),
        };
    }
    function getScope(bot) {
        const target = resolveTarget(bot);
        const existing = scopes.get(target.key);
        if (existing) {
            if (target.adapterInstance && !existing.adapterInstance)
                existing.adapterInstance = target.adapterInstance;
            return existing.publicScope;
        }
        const controller = new AbortController();
        const queues = new Map();
        const states = new Map();
        const cleanups = [];
        let disposed = false;
        const scopeTag = `bot-scope:${options.pluginId}:${target.key}`;
        const isolated = options.native
            .isolate(scopeTag, Symbol(scopeTag))
            .platform(target.platform)
            .intersect((session) => !session?.bot || session.bot.id === target.botId || session.selfId === target.botId);
        const fork = isolated.plugin(() => { });
        const baseChildCtx = options.scopedView(fork.ctx);
        const currentRef = () => ({
            platform: target.platform,
            botId: target.botId,
            adapterInstance: internal.adapterInstance,
        });
        const childCtx = new Proxy(baseChildCtx, {
            get(obj, prop, receiver) {
                if (prop === 'config')
                    return options.readConfigForBot(currentRef());
                if (prop === 'signal')
                    return controller.signal;
                if (prop === 'dataDir')
                    return (...parts) => scopeDataDir(...parts);
                if (prop === 'tempDir')
                    return (...parts) => scopeTempDir(...parts);
                return Reflect.get(obj, prop, receiver);
            },
        });
        function scopeDataDir(...parts) {
            const dir = options.dataDir('bots', safeSegment(target.platform), safeSegment(target.botId), ...parts);
            mkdirSync(dir, { recursive: true });
            return dir;
        }
        function scopeTempDir(...parts) {
            const dir = options.tempDir('bots', safeSegment(target.platform), safeSegment(target.botId), ...parts);
            mkdirSync(dir, { recursive: true });
            return dir;
        }
        function dispose() {
            if (disposed)
                return;
            disposed = true;
            scopes.delete(target.key);
            controller.abort();
            for (const fn of cleanups.splice(0).reverse()) {
                try {
                    fn();
                }
                catch { }
            }
            for (const entry of [...states.values()].reverse()) {
                try {
                    entry.dispose?.(entry.value);
                }
                catch { }
            }
            states.clear();
            queues.clear();
            try {
                fork.dispose();
            }
            catch { }
        }
        const publicScope = {
            platform: target.platform,
            botId: target.botId,
            key: target.key,
            get adapterInstance() {
                return internal.adapterInstance;
            },
            signal: controller.signal,
            get config() {
                return options.readConfigForBot(currentRef());
            },
            ctx: childCtx,
            enqueue(task, queueOpts) {
                const queueName = queueOpts?.queue || 'default';
                const prev = queues.get(queueName) ?? Promise.resolve();
                const run = prev.then(() => {
                    if (disposed || pluginDisposed || controller.signal.aborted) {
                        throw new Error(`机器人作用域已释放：${target.platform}/${target.botId}`);
                    }
                    return withActiveBot(currentRef(), () => task(publicScope));
                });
                const clear = () => {
                    if (queues.get(queueName) === settled)
                        queues.delete(queueName);
                };
                const settled = run.then(clear, clear);
                queues.set(queueName, settled);
                return run;
            },
            state(name, init, disposeFn) {
                const slot = states.get(name);
                if (slot)
                    return slot.value;
                const value = init(publicScope);
                states.set(name, { value, dispose: disposeFn });
                return value;
            },
            dataDir: scopeDataDir,
            tempDir: scopeTempDir,
            onDispose(fn) {
                if (disposed) {
                    try {
                        fn();
                    }
                    catch { }
                    return () => { };
                }
                cleanups.push(fn);
                return () => {
                    const idx = cleanups.indexOf(fn);
                    if (idx >= 0)
                        cleanups.splice(idx, 1);
                };
            },
            dispose,
        };
        const internal = {
            publicScope,
            platform: target.platform,
            botId: target.botId,
            key: target.key,
            adapterInstance: target.adapterInstance,
            dispose,
        };
        scopes.set(target.key, internal);
        if (pluginDisposed)
            dispose();
        return publicScope;
    }
    function disposeMatching(matcher) {
        for (const entry of [...scopes.values()]) {
            if (!matcher) {
                entry.dispose();
                continue;
            }
            const hitInstance = Boolean(matcher.adapterInstance && entry.adapterInstance === matcher.adapterInstance);
            const hitScope = Boolean(matcher.matchesScope &&
                matcher.matchesScope({ platform: entry.platform, botId: entry.botId }));
            if (hitInstance || hitScope)
                entry.dispose();
        }
    }
    const unregister = options.registerScopeDisposer?.(disposeMatching);
    options.onPluginDispose(() => {
        pluginDisposed = true;
        unregister?.();
        disposeMatching();
    });
    return {
        configForBot(bot) {
            const ref = resolveBotRef(bot);
            if (!ref)
                return options.readConfigForBot(undefined);
            const adapterInstance = ref.adapterInstance ?? options.adapterInstanceOf?.(ref.platform, ref.botId);
            return options.readConfigForBot(adapterInstance ? { ...ref, adapterInstance } : ref);
        },
        botScope: getScope,
        forBot(bot, factory, opts) {
            return getScope(bot).state(opts?.key ?? 'default', factory, opts?.dispose);
        },
        botScopes() {
            return [...scopes.values()].map((item) => item.publicScope);
        },
        disposeBotScope(bot) {
            const target = resolveTarget(bot);
            const entry = scopes.get(target.key);
            if (!entry)
                return false;
            entry.dispose();
            return true;
        },
    };
}
