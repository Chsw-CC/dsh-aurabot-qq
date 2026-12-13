export class ServiceError extends Error {
    constructor(name, readyWhenPresent, message) {
        super(message);
        this.service = name;
        this.readyWhenPresent = readyWhenPresent;
    }
    service;
    readyWhenPresent;
}
export class ServiceRegistry {
    view;
    constructor(view = (_name, _provider, impl) => impl) {
        this.view = view;
    }
    table = new Map();
    overrides = new Map();
    setOverride(name, service) {
        const before = this.has(name);
        if (service && this.overrides.get(name)?.impl === service)
            return;
        if (service) {
            const view = new Proxy(service, {
                get: (target, prop, receiver) => {
                    if (Reflect.has(target, prop))
                        return Reflect.get(target, prop, receiver);
                    const base = this.table.get(name)?.impl;
                    const value = base && Reflect.get(base, prop);
                    return typeof value === 'function' ? value.bind(base) : value;
                },
            });
            this.overrides.set(name, { impl: service, view });
        }
        else
            this.overrides.delete(name);
        const present = this.has(name);
        if (before !== present)
            for (const listener of this.listeners)
                listener(name, present);
    }
    listeners = new Set();
    onChange(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    provide(name, impl, provider = '') {
        const key = String(name || '').trim();
        if (!key || !impl || (typeof impl !== 'object' && typeof impl !== 'function'))
            throw new TypeError('服务需要名称以及对象或函数实现');
        const current = this.table.get(key);
        if (current)
            throw new ServiceError(key, false, `服务「${key}」已由「${current.provider}」提供，「${provider}」无法重复注册`);
        const item = { impl, provider };
        this.table.set(key, item);
        if (!this.overrides.has(key))
            for (const fn of this.listeners)
                fn(key, true);
        return () => {
            if (this.table.get(key) !== item)
                return;
            this.table.delete(key);
            if (!this.overrides.has(key))
                for (const fn of this.listeners)
                    fn(key, false);
        };
    }
    get(name) {
        const base = this.table.get(name);
        const impl = this.overrides.get(name)?.view ?? base?.impl;
        return (impl ? this.view(name, base?.provider, impl) : null);
    }
    provider(name) {
        return this.table.get(name)?.provider;
    }
    has(name) {
        return this.overrides.has(name) || this.table.has(name);
    }
    require(name) {
        const value = this.get(name);
        if (!value)
            throw new ServiceError(name, true, `缺少服务「${name}」，请启用对应的提供插件`);
        return value;
    }
    names() {
        return [...new Set([...this.table.keys(), ...this.overrides.keys()])].sort();
    }
}
