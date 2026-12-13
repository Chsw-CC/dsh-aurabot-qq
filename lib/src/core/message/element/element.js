import { parse } from "./parse.js";
export { parse } from "./parse.js";
function create(type, attrs = {}, children) {
    const element = { type, attrs: { ...attrs } };
    if (children && children.length)
        element.children = children;
    return element;
}
function text(content) {
    return create('text', { content: String(content ?? '') });
}
export const h = Object.assign((type, attrs, children) => create(type, attrs, children), {
    text,
    at: (id, name) => create('at', name ? { id: String(id), name } : { id: String(id) }),
    image: (url, extra = {}) => create('image', { url, ...extra }),
    voice: (url, extra = {}) => create('voice', { url, ...extra }),
    video: (url, extra = {}) => create('video', { url, ...extra }),
    file: (url, name) => create('file', name ? { url, name } : { url }),
    face: (id) => create('face', { id: String(id) }),
    quote: (id) => create('quote', { id: String(id) }),
    forward: (idOrChildren) => Array.isArray(idOrChildren)
        ? create('forward', {}, idOrChildren)
        : create('forward', { id: String(idOrChildren) }),
    parse,
    stringify,
    select,
    normalize,
    degrade,
    isElement,
});
export function isElement(value) {
    return (!!value &&
        typeof value === 'object' &&
        typeof value.type === 'string' &&
        !!value.attrs &&
        typeof value.attrs === 'object');
}
function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;');
}
function escapeText(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function stringify(elements) {
    return normalize(elements).map(render).join('');
}
function render(element) {
    if (element.type === 'text')
        return escapeText(String(element.attrs.content ?? ''));
    const attrs = Object.entries(element.attrs)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
        .join('');
    if (!element.children || !element.children.length)
        return `<${element.type}${attrs}/>`;
    return `<${element.type}${attrs}>${element.children.map(render).join('')}</${element.type}>`;
}
export function normalize(source) {
    const list = [];
    const push = (element) => {
        const last = list[list.length - 1];
        if (element.type === 'text') {
            const content = String(element.attrs.content ?? '');
            if (!content)
                return;
            if (last && last.type === 'text') {
                last.attrs.content = String(last.attrs.content ?? '') + content;
                return;
            }
            list.push(create('text', { content }));
            return;
        }
        list.push(element.children ? create(element.type, element.attrs, normalize(element.children)) : element);
    };
    if (source === null || source === undefined)
        return list;
    if (typeof source === 'string')
        return parse(source);
    if (Array.isArray(source)) {
        for (const item of source)
            if (item)
                push(item);
        return list;
    }
    push(source);
    return list;
}
export function select(source, selector) {
    const test = typeof selector === 'string' ? (element) => element.type === selector : selector;
    const out = [];
    const walk = (list) => {
        for (const element of list) {
            if (test(element))
                out.push(element);
            if (element.children)
                walk(element.children);
        }
    };
    walk(normalize(source));
    return out;
}
export function toText(source) {
    return select(source, 'text')
        .map((element) => String(element.attrs.content ?? ''))
        .join('');
}
const MEDIA_CAPABILITY = {
    image: 'image',
    voice: 'voice',
    video: 'video',
    file: 'file',
    forward: 'forward',
    quote: 'quote',
};
const PLACEHOLDER = {
    image: () => '[图片]',
    voice: () => '[语音]',
    video: () => '[视频]',
    file: (element) => '[文件] ' + String(element.attrs.name || element.attrs.url || ''),
    forward: () => '[合并转发]',
};
export function degrade(source, supports) {
    const out = [];
    for (const element of normalize(source)) {
        const needed = MEDIA_CAPABILITY[element.type];
        if (needed && !supports(needed)) {
            if (element.type === 'quote')
                continue;
            const placeholder = PLACEHOLDER[element.type];
            out.push(text(placeholder ? placeholder(element) : '[' + element.type + ']'));
            continue;
        }
        if (element.type === 'at' && !supports('at')) {
            out.push(text('@' + String(element.attrs.name || element.attrs.id || '')));
            continue;
        }
        if (element.type === 'face' && !supports('face')) {
            out.push(text('[表情]'));
            continue;
        }
        out.push(element.children
            ? create(element.type, element.attrs, degrade(element.children, supports))
            : element);
    }
    return normalize(out);
}
