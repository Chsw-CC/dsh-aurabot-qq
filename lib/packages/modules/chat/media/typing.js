export function createTyping({ isDisposed, getConfig, bot }) {
    const typing = new Map();
    function startTyping(key, chat) {
        if (isDisposed())
            return;
        const cfg = getConfig();
        if (chat.kind !== 'private' || !cfg.enabled || typing.has(key))
            return;
        const account = bot();
        if (typeof account?.sendTyping !== 'function')
            return;
        const ping = () => {
            if (!isDisposed())
                account.sendTyping(String(chat.userId), 'private').catch(() => { });
        };
        ping();
        const started = Date.now();
        const t = setInterval(() => {
            if (Date.now() - started > 6 * 60_000)
                return stopTyping(key);
            ping();
        }, 15_000);
        t.unref?.();
        typing.set(key, t);
    }
    function stopTyping(key) {
        const t = typing.get(key);
        if (t)
            clearInterval(t);
        typing.delete(key);
    }
    function stopAll() {
        for (const key of [...typing.keys()])
            stopTyping(key);
    }
    return { startTyping, stopTyping, stopAll };
}
