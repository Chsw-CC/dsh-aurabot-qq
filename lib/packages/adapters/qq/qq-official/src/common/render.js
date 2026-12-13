import { degrade, normalize, } from "../../../../../../src/core/message/element/element.js";
export function renderQQText(content, options) {
    if (typeof content === 'string' && !content.includes('<'))
        return content;
    const elements = degrade(normalize(content), options.supports);
    return join(elements, options);
}
function join(elements, options) {
    let out = '';
    for (const element of elements) {
        if (element.type === 'text') {
            out += String(element.attrs.content ?? '');
            continue;
        }
        if (element.type === 'at') {
            const id = String(element.attrs.id ?? '');
            out += options.at ? options.at(id) : `@${String(element.attrs.name || id)}`;
            continue;
        }
        if (element.children) {
            out += join(element.children, options);
            continue;
        }
        if (element.type === 'br') {
            out += '\n';
            continue;
        }
        if (element.type === 'quote')
            out += '[quote]';
    }
    return out;
}
