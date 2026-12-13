import { searchableText } from "./inspect.js";
const metadata = ['alt', 'title', 'name', 'filename', 'href', 'url', 'src'];
function searchable(elements) {
    const text = [], fields = [];
    const visit = (el) => {
        if (el.type === 'text')
            text.push(String(el.attrs.content || ''));
        if (el.type === 'br')
            text.push('\n');
        for (const key of metadata) {
            const value = el.attrs[key];
            const upload = ['src', 'url'].includes(key) &&
                ['image', 'audio', 'voice', 'video', 'file'].includes(el.type);
            if (upload &&
                typeof value === 'string' &&
                /^(?:file:|[a-z]:[\\/]|\/(?!\/)|\\\\)/i.test(value))
                continue;
            if (typeof value === 'string' && !(upload && /^(?:data:|base64:\/\/)/i.test(value)))
                fields.push(value);
        }
        el.children?.forEach(visit);
    };
    elements.forEach(visit);
    return [text.join(''), ...fields].flatMap(searchableText);
}
export function apply(ctx) {
    let saved = '';
    let expressions = [];
    let invalid = false;
    ctx.on('before-send', ({ elements, platform, botId }) => {
        const patterns = ctx.config.patterns ?? [];
        const revision = JSON.stringify(patterns);
        if (saved !== revision) {
            saved = revision;
            try {
                expressions = patterns.filter(Boolean).map((source) => new RegExp(source, 'iu'));
                invalid = false;
            }
            catch {
                invalid = true;
                ctx.logger.warn('出站正则格式无效，发送已暂停');
            }
        }
        if (invalid)
            return false;
        const content = searchable(elements);
        if (expressions.some((pattern) => content.some((field) => pattern.test(field) || pattern.test(field.normalize('NFKC'))))) {
            ctx.logger.warn('已拦截含敏感内容的出站消息（' + platform + ' / ' + botId + '）');
            return false;
        }
    });
}
