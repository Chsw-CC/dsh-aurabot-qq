export function createPluginScope(lifetime) {
    return Object.freeze({
        get isActive() {
            return !lifetime.aborted;
        },
        async run(work, cancellation) {
            const signal = cancellation && cancellation !== lifetime
                ? AbortSignal.any([lifetime, cancellation])
                : lifetime;
            signal.throwIfAborted();
            const result = await work(signal);
            signal.throwIfAborted();
            return result;
        },
    });
}
