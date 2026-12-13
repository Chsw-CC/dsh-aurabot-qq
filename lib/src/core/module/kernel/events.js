export function createModuleEvents(note) {
    let closed = false;
    const subscriptions = new Map();
    function subscribe(owner, event, listener, options) {
        if (closed)
            return () => { };
        const subscription = { owner, listener };
        const previous = subscriptions.get(event) ?? [];
        const prepend = typeof options === 'object' ? options.prepend : options;
        subscriptions.set(event, prepend ? [subscription, ...previous] : [...previous, subscription]);
        return () => {
            const remaining = subscriptions.get(event)?.filter((item) => item !== subscription);
            if (remaining?.length)
                subscriptions.set(event, remaining);
            else
                subscriptions.delete(event);
        };
    }
    async function invoke(item, event, args) {
        try {
            return await item.listener(...args);
        }
        catch (error) {
            note(item.owner, event, error);
        }
    }
    function emit(event, ...args) {
        if (event === 'chat/delivery')
            return;
        for (const item of subscriptions.get(event) ?? [])
            void invoke(item, event, args);
    }
    async function emitAsync(event, ...args) {
        if (event === 'chat/delivery')
            return;
        const listeners = subscriptions.get(event) ?? [];
        if (event === 'before-parse') {
            for (const item of listeners)
                await invoke(item, event, args);
        }
        else {
            await Promise.all(listeners.map((item) => invoke(item, event, args)));
        }
    }
    function dispatch(mode, caller, event, args) {
        if (event === 'chat/delivery')
            return;
        const listeners = subscriptions.get(event) ?? [];
        const call = (item) => item.listener.apply(caller, args);
        const bailed = (value) => value !== false && value != null;
        if (mode === 'waterfall')
            return (async () => {
                for (const item of listeners)
                    args[0] = await call(item);
                return args[0];
            })();
        if (mode === 'chain') {
            for (const item of listeners)
                args[0] = call(item);
            return args[0];
        }
        if (mode === 'serial')
            return (async () => {
                for (const item of listeners) {
                    const result = await call(item);
                    if (bailed(result))
                        return result;
                }
            })();
        if (mode === 'parallel')
            return Promise.all(listeners.map(call)).then(() => { });
        for (const item of listeners) {
            const result = call(item);
            if (mode === 'bail' && bailed(result))
                return result;
            if (mode === 'emit')
                void Promise.resolve(result).catch((error) => note(item.owner, event, error));
        }
    }
    async function claim(event, ...args) {
        for (const item of subscriptions.get(event) ?? []) {
            const result = await invoke(item, event, args);
            if (event === 'before-send' ? result === false : Boolean(result))
                return true;
        }
        return false;
    }
    async function filter(event, value, ...args) {
        for (const item of subscriptions.get(event) ?? []) {
            const result = await invoke(item, event, [value, ...args]);
            if (result === null)
                return null;
            if (result !== undefined)
                value = result;
        }
        return value;
    }
    function filterSync(event, value, ...args) {
        for (const { owner, listener } of subscriptions.get(event) ?? []) {
            try {
                const result = listener(value, ...args);
                if (result === null)
                    return null;
                if (result && typeof result.then === 'function') {
                    void Promise.resolve(result).catch((error) => note(owner, event, error));
                }
                else if (result !== undefined)
                    value = result;
            }
            catch (error) {
                note(owner, event, error);
            }
        }
        return value;
    }
    return {
        subscribe,
        dispatch,
        has: (event) => Boolean(subscriptions.get(event)?.length),
        emit,
        emitAsync,
        claim,
        filter,
        filterSync,
        close: () => {
            closed = true;
            subscriptions.clear();
        },
    };
}
