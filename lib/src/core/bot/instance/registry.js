export const botKey = (platform, id) => JSON.stringify([platform, id]);
export function findBot(bots, id, platform) {
    let match;
    for (const bot of bots) {
        if (!bot || bot.id !== id || (platform !== undefined && bot.platform !== platform))
            continue;
        if (match)
            return undefined;
        match = bot;
    }
    return match;
}
export class BotRegistry {
    bots = [];
    listeners = {
        online: new Set(),
        offline: new Set(),
        error: new Set(),
    };
    add(bot) {
        const index = this.bots.findIndex((item) => item?.platform === bot.platform && item.id === bot.id);
        if (index < 0)
            this.bots.push(bot);
        else
            this.bots[index] = bot;
    }
    remove(target) {
        const bot = typeof target === 'string' ? this.get(target) : target;
        const index = this.bots.indexOf(bot);
        if (index < 0)
            return false;
        this.bots.splice(index, 1);
        return true;
    }
    get(id, platform) {
        return findBot(this.bots, id, platform);
    }
    list() {
        return this.bots.slice();
    }
    on(event, listener) {
        this.listeners[event].add(listener);
        return () => this.listeners[event].delete(listener);
    }
    emit(event, ...args) {
        for (const listener of this.listeners[event]) {
            try {
                ;
                listener(...args);
            }
            catch { }
        }
    }
}
export function createBotsAccessor(registry) {
    return botCollection(registry.bots);
}
export function botCollection(source, wrap = (bot) => bot) {
    const originals = new WeakMap();
    const project = (bot) => {
        if (!bot)
            return undefined;
        const value = wrap(bot);
        originals.set(value, bot);
        return value;
    };
    const view = new Proxy(source, {
        get(items, prop, receiver) {
            if (prop === 'get')
                return (id, platform) => project(findBot(items, id, platform));
            if (prop === 'list')
                return () => Array.from(view);
            if (typeof prop === 'string' && /^\d+$/.test(prop))
                return project(items[Number(prop)]);
            if (typeof prop === 'string' && prop.includes(':'))
                return project(items.find((bot) => bot && `${bot.platform}:${bot.selfId}` === prop));
            return Reflect.get(items, prop, receiver);
        },
        set(items, prop, value) {
            return Reflect.set(items, prop, originals.get(value) ?? value);
        },
        deleteProperty(items, prop) {
            if (typeof prop === 'string' && prop.includes(':')) {
                const index = items.findIndex((bot) => bot && `${bot.platform}:${bot.selfId}` === prop);
                if (index < 0)
                    return false;
                items.splice(index, 1);
                return true;
            }
            return Reflect.deleteProperty(items, prop);
        },
    });
    return view;
}
