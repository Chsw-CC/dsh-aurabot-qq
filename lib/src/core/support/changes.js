import { watch } from 'node:fs';
import { resolve, sep } from 'node:path';
export function watchChanges(roots, onChange, warn) {
    const watchers = new Set();
    const files = new Set();
    let timer;
    let check;
    let unknown = false;
    let closed = false;
    let degraded = false;
    function send(batch) {
        if (!closed)
            void Promise.resolve()
                .then(() => !closed && onChange(batch))
                .catch((error) => warn(String(error)));
    }
    function verify(ms) {
        clearInterval(check);
        check = setInterval(() => send(null), ms);
        check.unref();
    }
    function failed(error) {
        if (closed)
            return;
        warn(`文件监听异常，改为每 3 秒校验一次：${error.message}`);
        degraded = true;
        verify(3000);
        send(null);
    }
    verify(30_000);
    for (const root of new Set(roots)) {
        try {
            const watcher = watch(root, { recursive: true, persistent: false }, (_, name) => {
                if (closed)
                    return;
                if (!name)
                    unknown = true;
                else {
                    if (name
                        .split(sep)
                        .some((part) => /^(?:node_modules|\.git|\.trash|\.aurabot-cache|\.clone-.*)$/.test(part)) ||
                        /(?:~|\.(?:tmp|swp|swo))$/.test(name))
                        return;
                    files.add(resolve(root, name));
                }
                clearTimeout(timer);
                timer = setTimeout(() => {
                    const batch = unknown ? null : new Set(files);
                    unknown = false;
                    files.clear();
                    send(batch);
                }, 100);
                timer.unref();
            });
            watchers.add(watcher);
            watcher.once('error', (error) => {
                watcher.close();
                watchers.delete(watcher);
                failed(error);
            });
        }
        catch (error) {
            failed(error);
        }
    }
    return {
        get degraded() {
            return degraded;
        },
        close() {
            closed = true;
            clearInterval(check);
            clearTimeout(timer);
            for (const watcher of watchers)
                watcher.close();
            watchers.clear();
        },
    };
}
