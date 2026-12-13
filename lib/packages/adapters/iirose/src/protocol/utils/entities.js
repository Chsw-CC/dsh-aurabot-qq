const entityMap = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '/': '&#x2F;',
};
const encodeRegex = /[&<>"'/]/g;
export function encode(str) {
    if (typeof str !== 'string')
        return '';
    return str.replace(encodeRegex, (s) => entityMap[s]);
}
const decodeEntityMap = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&#x2F;': '/',
};
const decodeRegex = /&amp;|&lt;|&gt;|&quot;|&#39;|&#x2F;/g;
export function decode(str) {
    if (typeof str !== 'string')
        return '';
    let last, decoded = str;
    do {
        last = decoded;
        decoded = last.replace(decodeRegex, (entity) => decodeEntityMap[entity]);
    } while (last !== decoded);
    return decoded;
}
