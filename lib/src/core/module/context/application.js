import { dependencyEntries } from "../dependency-declaration.js";
import { Context } from "./runtime.js";
import { createHttpClient } from "./http-client.js";
import { normalize } from "../../message/element/element.js";
export const availability = (name) => 'aurabot:service:' + name;
export function linkServices(root, services) {
    const active = new Map();
    const update = (name, present) => {
        if (present && !active.has(name))
            active.set(name, root.set(availability(name), { read: () => services.get(name) }));
        if (!present) {
            active.get(name)?.();
            active.delete(name);
        }
    };
    for (const name of services.names())
        update(name, true);
    const off = services.onChange?.(update);
    return () => {
        off?.();
        for (const dispose of active.values())
            dispose();
        active.clear();
    };
}
export function serviceKey(native, name) {
    return native.get(availability(name)) != null || native.get(name) == null
        ? availability(name)
        : name;
}
export function dependencyKeys(native, deps) {
    return Object.fromEntries(dependencyEntries(deps).map(([name, meta]) => [serviceKey(native, name), meta]));
}
export function applicationServices(root) {
    const has = (name) => root.get(availability(name)) != null || root.get(name) != null;
    return {
        has,
        onChange(listener) {
            return root.on('internal/service', (key) => {
                const name = key.startsWith('aurabot:service:') ? key.slice('aurabot:service:'.length) : key;
                listener(name, has(name));
            });
        },
    };
}
export function childLifetime(parent, native) {
    const controller = new AbortController();
    const signal = AbortSignal.any([parent, controller.signal]);
    const track = (cleanup) => {
        if (!signal.aborted)
            return native.collect('aurabot', cleanup);
        cleanup();
        return () => { };
    };
    native.on('dispose', () => controller.abort());
    return { signal, track };
}
const applications = new WeakMap();
export function bindApplication(pipeline, app) {
    applications.set(pipeline, app);
    return () => {
        if (applications.get(pipeline) === app)
            applications.delete(pipeline);
    };
}
export async function renderComponents(pipeline, elements, session) {
    const app = applications.get(pipeline);
    if (!app)
        return elements;
    async function transform(nodes, depth) {
        if (depth > 64)
            throw Error('消息组件递归超过 64 层');
        const result = [];
        for (const node of nodes) {
            const render = app.get('component:' + node.type);
            if (render) {
                const current = Object.create(session ?? null);
                current.transform = (source) => transform(normalize(source), depth + 1);
                result.push(...(await transform(normalize(await render(node.attrs, node.children || [], current)), depth + 1)));
            }
            else if (node.children?.length)
                result.push({ ...node, children: await transform(node.children, depth + 1) });
            else
                result.push(node);
        }
        return result;
    }
    const has = (nodes) => nodes.some((n) => app.get('component:' + n.type) || (n.children?.length && has(n.children)));
    return has(elements) ? transform(elements, 0) : elements;
}
export function matchResponse(app, session, matcher) {
    if (!app.filter(session) || (matcher.appel && !session.isDirect && !session.addressed))
        return;
    const text = session.stripped?.content ?? session.content ?? '';
    const pattern = matcher.pattern;
    const captures = pattern instanceof RegExp
        ? new RegExp(pattern.source, pattern.flags).exec(text)
        : (matcher.fuzzy ? text.startsWith(pattern) : text === pattern)
            ? [pattern]
            : null;
    if (!captures)
        return;
    return async () => normalize(typeof matcher.response === 'function'
        ? await matcher.response(session, captures)
        : matcher.response);
}
export function createScopedHttpClient(raw, ctx) {
    return createHttpClient(raw, ctx[Context.intercept].http || {}, (event, ...args) => ctx.emit(event, ...args));
}
