import { AsyncLocalStorage } from 'node:async_hooks';
const listeners = new WeakMap();
const keyOf = (s) => JSON.stringify([s.platform, s.bot.id, s.bot.selfId, s.type, s.guildId, s.channelId, s.userId]);
const commandLifetime = new AsyncLocalStorage();
export function withCommandLifetime(signal, action) {
    if (!signal)
        return commandLifetime.exit(action);
    return commandLifetime.run(signal, action);
}
export function assertCommandActive() {
    commandLifetime.getStore()?.throwIfAborted();
}
const waiterStarted = new AsyncLocalStorage();
export function runInteractiveCommand(action, report) {
    return new Promise((resolve, reject) => {
        let waiting = false;
        const release = () => {
            waiting = true;
            resolve({ waiting });
        };
        waiterStarted.run(release, async () => {
            try {
                resolve({ waiting: false, value: await action() });
            }
            catch (error) {
                if (waiting)
                    report(error);
                else
                    reject(error);
            }
        });
    });
}
export function waitForMessage(runner, source, timeout, options) {
    const lifetime = commandLifetime.getStore();
    const signal = lifetime && options.signal
        ? AbortSignal.any([lifetime, options.signal])
        : (lifetime ?? options.signal);
    if (signal?.aborted)
        return Promise.resolve(null);
    const key = keyOf(source);
    const entries = listeners.get(runner) ?? new Map();
    listeners.set(runner, entries);
    entries.get(key)?.cancel();
    return new Promise((resolve) => {
        function finish(message) {
            entries.delete(key);
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            resolve(message);
        }
        const cancel = () => finish(null);
        const timer = setTimeout(cancel, Math.max(1, Math.min(timeout || 30000, 600000)));
        timer.unref();
        signal?.addEventListener('abort', cancel, { once: true });
        waiterStarted.getStore()?.();
        entries.set(key, {
            cancel,
            deliver(message) {
                if (message.bot !== source.bot || (options.accept && !options.accept(message)))
                    return false;
                finish(message);
                return true;
            },
        });
    });
}
export function deliverMessage(runner, message) {
    const entries = listeners.get(runner);
    return !!(entries?.size && message.bot && entries.get(keyOf(message))?.deliver(message));
}
