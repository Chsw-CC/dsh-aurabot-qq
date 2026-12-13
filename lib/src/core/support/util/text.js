export function cleanText(text) {
    const s = String(text ?? '');
    return s.isWellFormed()
        ? s
        : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}
export const clipText = (text, n) => [...cleanText(text)].slice(0, n).join('');
export function isBlank(text) {
    const value = cleanText(text);
    return value.length === 0 || value.trim().length === 0;
}
export const cleanContent = (content) => content.map((c) => (c?.type === 'text' ? { ...c, text: cleanText(c.text) } : c));
