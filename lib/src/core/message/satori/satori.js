import { normalize, parse } from "../element/element.js";
export const standardMessageElements = [
    ['text', 'text'],
    ['at', 'at'],
    ['image', 'img'],
    ['voice', 'audio'],
    ['video', 'video'],
    ['file', 'file'],
    ['quote', 'quote'],
    ['forward', 'message forward'],
    ['sharp', 'sharp'],
    ['emoji', 'emoji'],
    ['button', 'button'],
    ['a', 'a'],
    ['br', 'br'],
    ['p', 'p'],
    ['b', 'b'],
    ['i', 'i'],
    ['u', 'u'],
    ['s', 's'],
    ['spl', 'spl'],
    ['code', 'code'],
    ['sup', 'sup'],
    ['sub', 'sub'],
];
const TO_SATORI = {
    text: 'text',
    at: 'at',
    image: 'img',
    voice: 'audio',
    video: 'video',
    file: 'file',
    quote: 'quote',
    forward: 'message',
    br: 'br',
};
const FROM_SATORI = {
    img: 'image',
    audio: 'voice',
};
const ATTR_OUT = { url: 'src' };
const ATTR_IN = { src: 'url' };
function alias(names, key) {
    return Object.hasOwn(names, key) ? names[key] : key;
}
function escapeText(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;');
}
function render(element) {
    const type = alias(TO_SATORI, element.type);
    if (element.type === 'text')
        return escapeText(String(element.attrs.content ?? ''));
    const attributes = element.type === 'forward' ? { ...element.attrs, forward: true } : element.attrs;
    const attrs = Object.entries(attributes)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => value === true
        ? ' ' + alias(ATTR_OUT, key)
        : ` ${alias(ATTR_OUT, key)}="${escapeAttr(value)}"`)
        .join('');
    if (!element.children || !element.children.length)
        return `<${type}${attrs}/>`;
    return `<${type}${attrs}>${element.children.map(render).join('')}</${type}>`;
}
export function toSatoriBody(source) {
    return normalize(source).map(render).join('');
}
export function toSatori(source) {
    return `<message>${toSatoriBody(source)}</message>`;
}
export function fromSatori(xml, accept) {
    const roots = parse(String(xml ?? ''), accept);
    const body = roots.length === 1 && roots[0].type === 'message' && !Object.keys(roots[0].attrs).length
        ? roots[0].children || []
        : roots;
    return normalize(body.map(convert));
}
function convert(element) {
    const forward = element.type === 'message' &&
        (element.attrs.forward === true || element.attrs.forward === 'true');
    const type = forward ? 'forward' : alias(FROM_SATORI, element.type);
    const attrs = {};
    for (const [key, value] of Object.entries(element.attrs))
        attrs[alias(ATTR_IN, key)] = value;
    if (forward)
        delete attrs.forward;
    return element.children?.length
        ? { type, attrs, children: element.children.map(convert) }
        : { type, attrs };
}
