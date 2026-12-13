import { DynamicSchemas } from "./dynamic-schema.js";
import * as Cordis from 'cordis';
import { RuntimeCommand } from "./runtime-command.js";
import { Schema } from "../../config/shape/schema.js";
export { Argv } from "./runtime-command.js";
const CordisContext = Cordis.Context;
export class Context extends CordisContext {
    static expose = Symbol.for('aurabot.expose');
    baseDir = process.cwd();
    options = {};
    filter = (_session) => true;
    dynamicSchemas = new DynamicSchemas();
    schema = Schema;
    permissions = {
        test: async (names, session) => names.every((name) => {
            const level = /^authority:(\d+)$/.exec(name);
            return level
                ? session.authority >= Number(level[1])
                : session.user?.permissions?.includes(name) === true;
        }),
    };
    satori = {};
    $processor = { _matchers: new Set() };
    $commander = {
        _commandList: new Set(),
        get: (name) => [...this.$commander._commandList].find((c) => c.name === name || Object.hasOwn(c._aliases, name)),
    };
    model = {
        tables: {},
        extend(name, fields, config) {
            const old = this.tables[name] ?? {};
            this.tables[name] = {
                ...old,
                ...config,
                fields: { ...old.fields, ...fields },
            };
        },
    };
    started = false;
    lifecycle = {
        flush: async () => {
            for (;;) {
                const work = [...this.registry.values()].flatMap((r) => [...r.fibers].map((f) => f.inertia).filter(Boolean));
                if (!work.length)
                    break;
                await Promise.all(work);
            }
        },
    };
    constructor() {
        super();
        for (const name of ['schema', 'permissions', 'model', 'satori', 'timer']) {
            this.reflect.provide(name, this[name]);
        }
    }
    get scope() {
        return this.fiber;
    }
    before(name, callback) {
        return this.on('before-' + name, callback, true);
    }
    chain(name, value, ...rest) {
        for (const fn of this.events.dispatch('emit', [name, value, ...rest]))
            value = fn(value, ...rest);
        return value;
    }
    get app() {
        return this[Context.root];
    }
    async start() {
        if (!this.app.started) {
            this.app.started = true;
            this.emit('ready');
        }
        await this.lifecycle.flush();
    }
    async stop() {
        await this.app.fiber.dispose();
    }
    collect(label, cleanup) {
        return this.fiber.effect(() => cleanup, label);
    }
    on(name, callback, options) {
        if (name === 'dispose')
            return this.collect(name, callback);
        if (name === 'ready' && this.app.started) {
            let live = true;
            queueMicrotask(() => {
                if (live)
                    callback();
            });
            return this.collect(name, () => {
                live = false;
            });
        }
        return this.events.on(name, callback, options);
    }
    get(name) {
        return this.reflect.get(name, false) ?? null;
    }
    set(name, value) {
        return this.fiber.effect(() => {
            const dispose = this.reflect.provide(name, value);
            this.emit('internal/service', name);
            return () => {
                const result = dispose();
                this.emit('internal/service', name);
                return result;
            };
        }, 'provide ' + name);
    }
    component(name, render) {
        return this.set('component:' + name, render);
    }
    logger(_name) {
        return console;
    }
    get timer() {
        return {
            setTimeout: (fn, ms) => {
                const handle = setTimeout(() => {
                    cancel();
                    fn();
                }, ms);
                const cancel = this.collect('timeout', () => clearTimeout(handle));
                return cancel;
            },
            setInterval: (fn, ms) => {
                const handle = setInterval(fn, ms);
                return this.collect('interval', () => clearInterval(handle));
            },
        };
    }
    sleep(ms) {
        return new Promise((resolve, reject) => {
            let done = false;
            const task = setTimeout(() => {
                done = true;
                cancel();
                resolve();
            }, ms);
            const cancel = this.collect('sleep', () => {
                clearTimeout(task);
                if (!done)
                    reject(new Error('插件已停止'));
            });
        });
    }
    throttle(fn, ms) {
        let last = -Infinity;
        return (...args) => {
            if (Date.now() - last >= ms) {
                last = Date.now();
                return fn(...args);
            }
        };
    }
    any() {
        return this.extend({ filter: () => true });
    }
    never() {
        return this.extend({ filter: () => false });
    }
    intersect(arg) {
        return this.extend({
            filter: (s) => this.filter(s) && (arg.filter || arg)(s),
        });
    }
    exclude(arg) {
        return this.extend({
            filter: (s) => this.filter(s) && !(arg.filter || arg)(s),
        });
    }
    union(arg) {
        return this.extend({
            filter: (s) => this.filter(s) || (arg.filter || arg)(s),
        });
    }
    by(key, ids) {
        return this.intersect((s) => (ids.length ? ids.includes(s[key]) : !!s[key]));
    }
    platform(...ids) {
        return this.by('platform', ids);
    }
    self(...ids) {
        return this.by('selfId', ids);
    }
    user(...ids) {
        return this.by('userId', ids);
    }
    guild(...ids) {
        return this.by('guildId', ids);
    }
    channel(...ids) {
        return this.by('channelId', ids);
    }
    private(...ids) {
        return this.intersect((s) => s.isDirect && (!ids.length || ids.includes(s.userId)));
    }
    command(def, _description = '', config = {}) {
        const rawHead = def.trim().split(/\s+/)[0];
        const name = rawHead.startsWith('/') ? rawHead : rawHead.replace(/\//g, '.');
        const existing = this.$commander.get(name);
        if (existing)
            return existing;
        const cmd = new RuntimeCommand(name, def, config, this);
        cmd.parent = this.$commander.get(name.slice(0, name.lastIndexOf('.')));
        this.$commander._commandList.add(cmd);
        this.collect('command', () => cmd.dispose());
        this.emit('command-added', cmd);
        return cmd;
    }
}
