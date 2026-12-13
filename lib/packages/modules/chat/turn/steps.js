export function reasoningOf(message) {
    if (!message || !Array.isArray(message.content))
        return '';
    return message.content
        .filter((b) => b && b.type === 'reasoning' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
}
export function takeInterim(st, { turn, step, text }) {
    const said = String(text || '').trim();
    if (!said)
        return null;
    const sameTurn = st.interimTurn === turn;
    const laterStep = Number.isFinite(step) && (st.interimStep < 0 || step > st.interimStep);
    const prev = sameTurn && st.interimText && laterStep && st.interimText !== said ? st.interimText : null;
    st.interimTurn = turn;
    st.interimText = said;
    st.interimStep = Number.isFinite(step) ? step : -1;
    return prev;
}
const FINAL_MARK_RE = /(?:^|\n)[ \t]*(?:最终(?:回复)?|定稿|Final|(?:[0-9０-９]+|[一二三四五六七八九十两]+)[ \t]*(?:lines?|行))[ \t]*[:：]/gi;
const TRAILING_RE = /\n[ \t]*(?:Careful|Note|Watch|Beware|自检|注意|注意点)[ \t]*[:：]/i;
export function rescueFromThinking(thinking) {
    const s = String(thinking || '').trim();
    if (!s)
        return '';
    let last = null;
    for (const m of s.matchAll(FINAL_MARK_RE))
        last = m;
    if (!last)
        return '';
    const body = s.slice(last.index + last[0].length);
    const cut = body.search(TRAILING_RE);
    return (cut >= 0 ? body.slice(0, cut) : body).trim();
}
export function everyStepMode(value, st) {
    if (value === 'auto')
        return !(st && st.sawToolCall);
    return Boolean(value);
}
export function adoptInterim(st, { turn = 0, step = -1 } = {}) {
    if (!st || st.interimTurn !== turn)
        return '';
    const text = String(st.interimText || '').trim();
    if (!text)
        return '';
    if (!(Number(st.interimStep) < Number(step)))
        return '';
    st.interimText = '';
    st.interimStep = -1;
    return text;
}
export function mergeStepText(prev, next) {
    const a = String(prev || '').trim();
    const b = String(next || '').trim();
    if (!b)
        return a;
    if (!a)
        return b;
    if (a === b || a.endsWith(b))
        return a;
    if (b.includes(a))
        return b;
    return `${a}\n\n${b}`;
}
export function similarText(a, b) {
    const norm = (x) => String(x || '')
        .toLowerCase()
        .replace(/<\/?message>/g, '')
        .replace(/[\s\p{P}\p{S}]+/gu, '');
    const x = norm(a);
    const y = norm(b);
    if (!x || !y)
        return 0;
    if (x === y)
        return 1;
    const grams = (s) => {
        const set = new Set();
        if (s.length === 1)
            set.add(s);
        for (let i = 0; i < s.length - 1; i++)
            set.add(s.slice(i, i + 2));
        return set;
    };
    const gx = grams(x);
    const gy = grams(y);
    let inter = 0;
    for (const g of gx)
        if (gy.has(g))
            inter++;
    const union = gx.size + gy.size - inter;
    return union ? inter / union : 0;
}
