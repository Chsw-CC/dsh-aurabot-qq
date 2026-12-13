const text = (content) => ({ type: 'text', data: { text: content } });
const escapes = { '&amp;': '&', '&#91;': '[', '&#93;': ']', '&#44;': ',' };
const decode = (value, attribute = false) => value.replace(attribute ? /&(?:amp|#91|#93|#44);/g : /&(?:amp|#91|#93);/g, (entity) => escapes[entity]);
export function oneBotSegments(input) {
    if (Array.isArray(input))
        return input.flatMap((segment) => {
            if (typeof segment === 'string')
                return [text(segment)];
            if (!segment || typeof segment.type !== 'string')
                return [];
            return [
                {
                    type: segment.type,
                    data: segment.data && typeof segment.data === 'object' ? segment.data : {},
                },
            ];
        });
    if (typeof input !== 'string')
        return [];
    const segments = [];
    let offset = 0;
    for (const match of input.matchAll(/\[CQ:([\w-]+)((?:,[^,=\[\]]+=[^,\[\]]*)*)\]/g)) {
        if (match.index > offset)
            segments.push(text(decode(input.slice(offset, match.index))));
        const fields = [];
        for (const attr of match[2].slice(1).split(',').filter(Boolean)) {
            const eq = attr.indexOf('=');
            fields.push([attr.slice(0, eq), decode(attr.slice(eq + 1), true)]);
        }
        segments.push({ type: match[1], data: Object.fromEntries(fields) });
        offset = match.index + match[0].length;
    }
    if (offset < input.length)
        segments.push(text(decode(input.slice(offset))));
    return segments;
}
