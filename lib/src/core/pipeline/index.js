import { isSendReceipt } from "../bot/send-events.js";
import { RegistrationConflict } from "../module/conflict.js";
import { defaultAuthoritiesFor } from "./overrides.js";
import { deliverMessage, runInteractiveCommand } from "./prompt.js";
import { AsyncLocalStorage } from 'node:async_hooks';
export const DEFAULT_CONFIG = {
    commandPrefixes: [null, '/'],
    middlewareAfterCommand: false,
};
function matchesPrefix(text, prefix) {
    return text.startsWith(prefix) || (prefix === '/' && text.startsWith('／'));
}
const NOT_CONSUMED = { handled: false, by: null };
export function normalizeCommandName(raw) {
    return String(raw ?? '').trim();
}
export class Pipeline {
    entries = [];
    commands = new Map();
    llmHandler = null;
    onError;
    grant;
    allowCommand;
    getCommandOverrides;
    cooldowns = new Map();
    seq = 0;
    executing = new AsyncLocalStorage();
    ownerOnly = new WeakSet();
    config = { ...DEFAULT_CONFIG };
    constructor(options = {}) {
        const { onError, grant, allowCommand, getCommandOverrides, ...config } = options;
        this.allowCommand = allowCommand;
        this.config = { ...DEFAULT_CONFIG, ...config };
        this.onError = onError;
        this.grant = grant;
        this.getCommandOverrides = getCommandOverrides;
    }
    setGrant(grant) {
        this.grant = grant;
    }
    setCommandOverrides(fn) {
        this.getCommandOverrides = fn;
    }
    overrideOf(primary) {
        const map = this.getCommandOverrides?.();
        return map?.[primary];
    }
    primaryNames() {
        const out = new Set();
        for (const [name, entry] of this.commands) {
            out.add(entry.primary || name);
        }
        return [...out];
    }
    disabledSetOf(primary) {
        const list = this.overrideOf(primary)?.disabledNames ?? [];
        return new Set(list.map((item) => normalizeCommandName(item).toLowerCase()).filter(Boolean));
    }
    triggerNamesOf(primary) {
        const main = this.commands.get(primary);
        if (!main)
            return [];
        const disabled = this.disabledSetOf(primary);
        const raw = [primary, ...(main.aliases ?? []), ...(this.overrideOf(primary)?.aliases ?? [])];
        const seen = new Set();
        const out = [];
        for (const item of raw) {
            const trimmed = normalizeCommandName(item);
            if (!trimmed)
                continue;
            const lower = trimmed.toLowerCase();
            if (disabled.has(lower) || seen.has(lower))
                continue;
            seen.add(lower);
            out.push(trimmed);
        }
        return out;
    }
    resolveActiveCommand(candidate, session, filtered) {
        if (!candidate)
            return null;
        const lower = candidate.toLowerCase();
        for (const primary of this.primaryNames()) {
            const triggers = this.triggerNamesOf(primary);
            const exact = triggers.find((item) => item === candidate);
            const matched = exact ?? triggers.find((item) => item.toLowerCase() === lower);
            if (matched && this.matches(primary, session, filtered)) {
                return { primary, trigger: matched };
            }
        }
        return null;
    }
    list(session, instance) {
        const out = new Map();
        for (const [name, entry] of this.commands) {
            const primary = entry.primary || name;
            if (out.has(primary))
                continue;
            const owner = this.commands.get(primary) ?? entry;
            if (instance && (owner.instance ?? owner.module) !== instance)
                continue;
            const info = this.infoOf(primary);
            if (session &&
                (!this.triggerNamesOf(primary).length ||
                    !(this.matches(primary, session) && this.allowed(session, info))))
                continue;
            out.set(primary, info);
        }
        return [...out.values()];
    }
    infoOf(name) {
        const entry = this.commands.get(name);
        if (!entry)
            return { name, aliases: [], description: '子指令目录', module: '', authority: 1 };
        const primary = entry.primary || name;
        const main = this.commands.get(primary) ?? entry;
        const override = this.overrideOf(primary);
        const declaredAliases = [...(main.aliases ?? [])];
        const disabled = this.disabledSetOf(primary);
        const mergedAliases = [
            ...new Set([...declaredAliases, ...(override?.aliases ?? [])].filter((alias) => alias && alias !== primary && !disabled.has(alias.toLowerCase()))),
        ];
        const authorities = Array.isArray(override?.authorities)
            ? [...override.authorities]
            : defaultAuthoritiesFor(main.authority ?? 1);
        return {
            name: primary,
            aliases: mergedAliases,
            declaredAliases,
            disabledNames: override?.disabledNames ? [...override.disabledNames] : [],
            cooldownSec: override?.cooldownSec ?? 0,
            authorities,
            ...(override ? { override } : {}),
            description: main.description ?? '',
            ...(main.examples?.length && { examples: [...main.examples] }),
            ...(main.usage && { usage: main.usage }),
            authority: main.authority ?? 1,
            module: main.module ?? '',
            ...(main.instance ? { instance: main.instance } : {}),
            ...(main.silentUnpermitted ? { silentUnpermitted: true } : {}),
        };
    }
    allowed(session, info) {
        if (this.allowCommand && !this.allowCommand(session, info))
            return false;
        if (Array.isArray(info.override?.authorities)) {
            const level = session.authority ?? 1;
            return info.override.authorities.includes(level);
        }
        if ((session.authority ?? 1) >= info.authority)
            return true;
        try {
            return Boolean(this.grant?.(session, info));
        }
        catch {
            return false;
        }
    }
    checkCooldown(session, info) {
        const sec = info.cooldownSec ?? 0;
        if (sec <= 0)
            return true;
        const key = `${info.name}\0${session.bot?.platform ?? ''}\0${session.channelId ?? ''}\0${session.userId ?? ''}`;
        const now = Date.now();
        const last = this.cooldowns.get(key) ?? 0;
        if (last > 0 && now - last < sec * 1000)
            return false;
        if (this.cooldowns.size > 2000) {
            for (const [k, ts] of this.cooldowns) {
                if (now - ts > 86400 * 1000)
                    this.cooldowns.delete(k);
            }
        }
        this.cooldowns.set(key, now);
        return true;
    }
    use(fn, options = {}) {
        const name = options.name || `mw-${++this.seq}`;
        if (this.entries.some((e) => e.name === name))
            throw new Error(`中间件名「${name}」重复了`);
        const entry = { name, kind: 'middleware', fn, options };
        const at = options.prepend ? 0 : this.positionOf(options.before, options.after);
        if (at < 0)
            throw new Error(`before / after 指向的「${options.before || options.after}」不存在`);
        this.entries.splice(at, 0, entry);
        return () => {
            const i = this.entries.indexOf(entry);
            if (i >= 0)
                this.entries.splice(i, 1);
        };
    }
    command(name, handler, options = {}) {
        const cleanName = normalizeCommandName(name);
        if (!cleanName)
            throw new Error('指令名不能为空');
        const cleanPrimary = options.primary ? normalizeCommandName(options.primary) : undefined;
        const cleanAliases = Array.isArray(options.aliases)
            ? [...new Set(options.aliases.map((item) => normalizeCommandName(item)).filter(Boolean))]
            : undefined;
        for (const [registered, existing] of this.commands) {
            if (registered.toLowerCase() === cleanName.toLowerCase()) {
                throw new RegistrationConflict('指令', cleanName, existing.instance || existing.module || 'core', options.instance || options.module || 'core');
            }
        }
        const entry = {
            ...options,
            builtinOwnerCommand: options.module === 'owner-commands' && options.builtinOwnerCommand === true,
            ...(cleanPrimary ? { primary: cleanPrimary } : {}),
            ...(cleanAliases ? { aliases: cleanAliases } : {}),
            handler,
        };
        this.commands.set(cleanName, entry);
        return () => {
            if (this.commands.get(cleanName) === entry)
                this.commands.delete(cleanName);
        };
    }
    onLlm(handler) {
        this.llmHandler = handler;
        return () => {
            if (this.llmHandler === handler)
                this.llmHandler = null;
        };
    }
    order() {
        return ['command', ...this.entries.map((e) => e.name), 'llm'];
    }
    parseCommand(content) {
        const text = String(content ?? '').trimStart();
        for (const prefix of this.config.commandPrefixes) {
            if (prefix === null)
                continue;
            if (prefix && matchesPrefix(text, prefix)) {
                const rest = text.slice(prefix.length).trimStart();
                const path = this.findPath(rest, { content: text }, false);
                return { prefix, ...(path ? { command: path.trigger, args: path.args } : splitWord(rest)) };
            }
        }
        const resolved = this.findPath(text, { content: text }, false);
        if (this.config.commandPrefixes.includes(null) && resolved)
            return { prefix: null, command: resolved.trigger, args: resolved.args };
        return { prefix: null, command: '', args: '' };
    }
    async runMatchedCommand(session, parsed) {
        const entry = this.commands.get(parsed.command);
        if (!entry) {
            const value = this.childHelp(parsed.command, session);
            if (!value)
                return null;
            if ('send' in session && typeof session.send === 'function') {
                await session.send(value);
                return { handled: true, by: 'command' };
            }
            return { handled: true, by: 'command', value };
        }
        const info = this.infoOf(parsed.command);
        if (!this.allowed(session, info)) {
            if (parsed.prefixed || info.silentUnpermitted || Array.isArray(info.override?.authorities)) {
                return { handled: true, by: 'command' };
            }
            return null;
        }
        if (!this.checkCooldown(session, info)) {
            return { handled: true, by: 'command' };
        }
        try {
            const { waiting, value } = await runInteractiveCommand(() => entry.handler(session, parsed.args, parsed.trigger), (error) => this.report('command', error));
            if (waiting || this.ownerOnly.has(session) || !this.config.middlewareAfterCommand)
                return {
                    handled: true,
                    by: 'command',
                    value: isSendReceipt(value) ? undefined : value,
                };
            return null;
        }
        catch (error) {
            this.report('command', error);
            return { handled: true, by: 'command', error: messageOf(error) };
        }
    }
    async dispatchOwnerCommand(session, revalidate) {
        if (session.authority !== 5)
            return null;
        this.ownerOnly.add(session);
        const parsed = this.findCommand(session);
        if (!parsed)
            return null;
        const entry = this.commands.get(parsed.command);
        if (!entry?.builtinOwnerCommand)
            return null;
        if (!(await revalidate()) || this.commands.get(parsed.command) !== entry)
            return NOT_CONSUMED;
        return (await this.runMatchedCommand(session, parsed)) ?? NOT_CONSUMED;
    }
    async dispatch(session) {
        if (!this.executing.getStore() && deliverMessage(this, session))
            return { handled: true, by: 'middleware' };
        const parsed = this.findCommand(session);
        if (parsed) {
            const handled = await this.runMatchedCommand(session, parsed);
            if (handled)
                return handled;
        }
        const result = await this.run(0, session);
        if (result.handled)
            return result;
        if (!this.llmHandler)
            return NOT_CONSUMED;
        try {
            return {
                handled: true,
                by: 'llm',
                value: await this.llmHandler(session),
            };
        }
        catch (error) {
            this.report('llm', error);
            return { handled: true, by: 'llm', error: messageOf(error) };
        }
    }
    async execute(session, text) {
        if (this.executing.getStore())
            return { handled: false, by: null, error: 'execute 不允许递归调用' };
        return this.executing.run(true, () => this.dispatch(forkSession(session, String(text ?? ''))));
    }
    resolve(content) {
        const found = this.findCommand({ content: String(content ?? '') }, false);
        return found ? this.infoOf(found.command) : null;
    }
    resolveSession(session, filtered = false) {
        const found = this.findCommand(session, filtered);
        return found ? this.infoOf(found.command) : null;
    }
    extractCommandText(session) {
        const elements = session.elements;
        const selfId = String(session.selfId ?? session.bot?.selfId ?? '');
        if (Array.isArray(elements) && elements.length) {
            let index = 0;
            let strippedAt = false;
            while (index < elements.length) {
                const el = elements[index];
                if (el.type === 'text' && !String(el.attrs?.content ?? '').trim()) {
                    index++;
                    continue;
                }
                if (el.type === 'quote' && !strippedAt) {
                    index++;
                    continue;
                }
                if (el.type === 'at') {
                    if (!selfId || el.attrs?.type === 'all' || String(el.attrs?.id ?? '') !== selfId)
                        return '';
                    strippedAt = true;
                    index++;
                    continue;
                }
                break;
            }
            if (strippedAt) {
                const rest = elements
                    .slice(index)
                    .filter((el) => el.type === 'text')
                    .map((el) => String(el.attrs?.content ?? ''))
                    .join('')
                    .trimStart();
                return rest;
            }
        }
        let raw = String(session.content ?? '').trimStart();
        while (raw.startsWith('<at ')) {
            const match = raw.match(/^<at\b([^>]*?)\/>/);
            if (!match)
                break;
            const attrs = match[1] || '';
            if (/\btype\s*=\s*["']all["']/i.test(attrs))
                break;
            const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
            if (!selfId || !idMatch || idMatch[1] !== selfId)
                return '';
            raw = raw.slice(match[0].length).trimStart();
        }
        return raw;
    }
    findCommand(session, filtered = true) {
        const text = this.extractCommandText(session);
        for (const prefix of this.config.commandPrefixes) {
            if (!prefix)
                continue;
            if (!matchesPrefix(text, prefix))
                continue;
            const found = this.lookup(text.slice(prefix.length).trimStart(), session, filtered);
            if (found)
                return { ...found, prefixed: true };
        }
        if (this.config.commandPrefixes.includes(null)) {
            const resolved = this.findPath(text, session, filtered);
            if (resolved)
                return { ...resolved, prefixed: false };
        }
        return null;
    }
    childHelp(parent, session) {
        const children = new Map();
        const prefix = parent.toLowerCase() + '.';
        for (const primary of this.primaryNames()) {
            if (!primary.toLowerCase().startsWith(prefix) ||
                !this.triggerNamesOf(primary).includes(primary) ||
                !this.matches(primary, session))
                continue;
            const info = this.infoOf(primary);
            if (!this.allowed(session, info))
                continue;
            const tail = primary.slice(prefix.length);
            const name = tail.split('.')[0];
            if (!children.has(name) || name === tail)
                children.set(name, name === tail ? info.description : '');
        }
        if (!children.size)
            return '';
        return [
            '当前子指令有：',
            ...Array.from(children, ([name, description]) => description ? name + '：' + description : name),
        ].join('\n');
    }
    findPath(rest, session, filtered) {
        let { command, args } = splitWord(rest);
        if (!command)
            return null;
        let match = null;
        const names = this.primaryNames();
        while (command) {
            const resolved = this.resolveActiveCommand(command, session, filtered);
            const key = command.toLowerCase();
            const hasChildren = names.some((name) => name.toLowerCase().startsWith(key + '.'));
            if (resolved)
                match = { command: resolved.primary, trigger: resolved.trigger, args };
            else if (hasChildren &&
                !args &&
                !names.some((name) => name.toLowerCase() === key) &&
                this.childHelp(command, session))
                return { command, trigger: command, args: '' };
            if (!args || !hasChildren)
                break;
            const next = splitWord(args);
            command += '.' + next.command;
            args = next.args;
        }
        return match;
    }
    lookup(rest, session, filtered) {
        const path = this.findPath(rest, session, filtered);
        if (path)
            return path;
        const { command } = splitWord(rest);
        const gluedCandidates = [];
        for (const primary of this.primaryNames()) {
            if (!this.matches(primary, session, filtered))
                continue;
            for (const trigger of this.triggerNamesOf(primary)) {
                if (/[一-龥]/.test(trigger) && command.startsWith(trigger)) {
                    gluedCandidates.push({ primary, trigger });
                }
            }
        }
        gluedCandidates.sort((a, b) => b.trigger.length - a.trigger.length);
        const glued = gluedCandidates[0];
        return glued
            ? {
                command: glued.primary,
                trigger: glued.trigger,
                args: rest.slice(glued.trigger.length).trim(),
            }
            : null;
    }
    matches(command, session, filtered = true) {
        const entry = this.commands.get(command);
        if (!entry || (this.ownerOnly.has(session) && !entry.builtinOwnerCommand))
            return false;
        const filter = entry.filter;
        if (!filter || !filtered)
            return true;
        try {
            return Boolean(filter(session));
        }
        catch {
            return false;
        }
    }
    async run(index, session) {
        if (index >= this.entries.length)
            return NOT_CONSUMED;
        const entry = this.entries[index];
        let downstream;
        let active = true;
        const next = () => (downstream ??= active ? this.run(index + 1, session) : Promise.resolve(NOT_CONSUMED));
        try {
            const value = await withTimeout(entry.fn(session, next), entry.options.timeoutMs);
            if (!downstream)
                return { handled: true, by: 'middleware', value };
            return downstream;
        }
        catch (error) {
            this.report(entry.name, error);
            if (entry.options.onError === 'throw')
                throw error;
            if (hasSent(session))
                return { handled: true, by: 'middleware', error: messageOf(error) };
            return downstream ?? this.run(index + 1, session);
        }
        finally {
            active = false;
        }
    }
    report(stage, error) {
        try {
            this.onError?.({ stage, error });
        }
        catch { }
    }
    positionOf(before, after) {
        if (before) {
            if (before === 'middleware')
                return 0;
            if (before === 'llm')
                return this.entries.length;
            const i = this.entries.findIndex((e) => e.name === before);
            return i;
        }
        if (after) {
            if (after === 'command')
                return 0;
            if (after === 'middleware')
                return this.entries.length;
            const i = this.entries.findIndex((e) => e.name === after);
            return i < 0 ? -1 : i + 1;
        }
        return this.entries.length;
    }
}
function messageOf(error) {
    return String(error?.message ?? error).slice(0, 300);
}
function hasSent(session) {
    return Number(session.sentCount) > 0;
}
function forkSession(session, content) {
    if (typeof session.withContent === 'function')
        return session.withContent(content);
    return Object.assign(Object.create(Object.getPrototypeOf(session)), session, {
        content,
    });
}
function splitWord(source) {
    const match = source.match(/^(\S+)(?:\s+([\s\S]*))?$/);
    if (!match)
        return { command: '', args: '' };
    return { command: match[1], args: (match[2] ?? '').trim() };
}
function withTimeout(value, timeoutMs) {
    if (!timeoutMs || timeoutMs <= 0)
        return Promise.resolve(value);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`中间件超时（${timeoutMs}ms）`)), timeoutMs);
        Promise.resolve(value)
            .then(resolve, reject)
            .finally(() => clearTimeout(timer));
    });
}
