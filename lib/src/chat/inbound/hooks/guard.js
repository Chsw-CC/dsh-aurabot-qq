export const SILENCE = '[沉默]';
const CJK = /[\u4e00-\u9fff]/;
const META_WORDS = /(?:not addressed|silence|i could|i should|i need|i think|i'll|i will|let me|reply|draft|final|one line|\d+ lines?|no reply|skip|ignore)/i;
const META_ZH = /(?:^|[。！？；，\s])(?:这条不是对我说的|不用接|不想接|保持沉默|先不接|跟我没关系)/;
const DRAFT_MARK = /(?:^|\n)[ \t]*(?:Reply|Careful|Note|Watch|Draft|Final|Plan|自检|注意|定稿|草稿|思考|内心)[ \t]*[:：]/i;
const EN_SENTENCE = /[A-Za-z][^\u4e00-\u9fff\n]{0,200}?[.!?]/g;
const MAX_GUARD_CHARS = 2000;
const MAX_CODE_CHARS = 20000;
const CODE_FENCE = /```/;
const LONG_TOKEN = /[A-Za-z0-9+/=_-]{40,}/;
export function stripThinkingPrefix(text) {
    const s = String(text || '');
    if (!s.trim())
        return '';
    let last = null;
    for (const m of s.matchAll(EN_SENTENCE)) {
        if (META_WORDS.test(m[0]))
            last = m;
    }
    if (!last) {
        const zh = META_ZH.exec(s);
        if (zh && zh.index <= 24 && s.length <= 40)
            return '';
        return s;
    }
    const rest = s.slice(last.index + last[0].length).trim();
    if (!CJK.test(rest))
        return '';
    if (rest.replace(/\[沉默\]|\[silence\]/gi, '').replace(/[\s\p{P}]/gu, '') === '')
        return '';
    return rest;
}
export function isDegenerate(text) {
    const s = String(text || '').replace(/\s+/g, '');
    if (s.length < 24)
        return false;
    const max = Math.min(s.length, MAX_GUARD_CHARS);
    for (let len = 2; len <= 8; len++) {
        for (let i = 0; i + len * 4 <= max; i++) {
            const unit = s.slice(i, i + len);
            if (!unit.trim())
                continue;
            let n = 1;
            while (i + (n + 1) * len <= s.length && s.slice(i + n * len, i + (n + 1) * len) === unit)
                n++;
            if (n >= 4 && n * len >= 24 && (n * len) / s.length > 0.5)
                return true;
        }
    }
    return false;
}
function isBlank(text) {
    const t = String(text || '').replace(/\[沉默\]|\[silence\]/gi, '');
    return t.replace(/[\s\p{P}\p{S}]/gu, '') === '';
}
const PROTO_TAG_ALL = /<\s*\/?\s*(?:acp|state|x?invoke|x?parameter|x?function_calls?|x?tool_calls?|x?tool_use|antml:[a-z_]+)(?=[\s/>])[^<>]*>/gi;
const ANY_TAG = /<\s*\/?\s*[A-Za-z][\w:-]*(?:\s[^<>]*)?>/g;
const PROTO_ATTR_RUN = /(?:=\s*)?"[^"]*"\s*(?:(?:[a-z][\w:-]*)\s*=\s*"[^"]*"\s*)+>>?/gi;
const PROTO_MSG_ID = /\bm\d{4,8}\b/g;
const PROTO_TIME_TAIL = /(?:\d{1,4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s*">/g;
const LEGIT_MARKUP = /<\s*\/?\s*(?:poke|voice|sticker|face|reply|at|state)\b[^<>]*>/i;
function isProtocolResidue(text, declared) {
    const t = String(text || '');
    if (!t.trim())
        return true;
    if (LEGIT_MARKUP.test(t))
        return false;
    if (declared &&
        Array.from(t.matchAll(/<([a-z][\w:-]*)(?=[\s/>])/gi)).some((m) => Object.hasOwn(declared, m[1])))
        return false;
    const hollow = t
        .replace(/```[\s\S]*?```/g, '')
        .replace(PROTO_TAG_ALL, '')
        .replace(ANY_TAG, '')
        .replace(PROTO_ATTR_RUN, '')
        .replace(PROTO_TIME_TAIL, '')
        .replace(PROTO_MSG_ID, '');
    if (/[\u4e00-\u9fff]/.test(hollow))
        return false;
    return !/[A-Za-z0-9]{2,}/.test(hollow.replace(/[=<>/\\"'`\-_.:;,|]+/g, ' '));
}
export function codeFenceInstruction() {
    return ('【贴代码/命令行时】回复里如果要给对方看代码、命令行、日志，请用 ``` 围栏包起来（例如 ```js … ```）。' +
        '没包起来的长文本会被当成超长内容拦下，包起来就不会。');
}
export function guardOutgoing(text, opts = {}) {
    const raw = String(text || '').trim();
    if (!raw)
        return { ok: false, text: '', reason: 'empty' };
    if (opts.framed) {
        return raw.length > (CODE_FENCE.test(raw) ? MAX_CODE_CHARS : MAX_GUARD_CHARS)
            ? { ok: false, text: '', reason: 'too-long' }
            : { ok: true, text: raw, reason: '' };
    }
    if (CODE_FENCE.test(raw)) {
        if (raw.length > MAX_CODE_CHARS)
            return { ok: false, text: '', reason: 'too-long' };
        const at = raw.indexOf('```');
        const head = stripThinkingPrefix(raw.slice(0, at));
        const body = raw.slice(at);
        const merged = [head, body].filter(Boolean).join('\n').trim();
        if (isBlank(merged))
            return { ok: false, text: '', reason: 'blank' };
        return { ok: true, text: merged, reason: '' };
    }
    if (raw.length > MAX_GUARD_CHARS)
        return { ok: false, text: '', reason: 'too-long' };
    const work = stripThinkingPrefix(raw);
    if (!work)
        return { ok: false, text: '', reason: 'thinking-only' };
    if (isBlank(work))
        return { ok: false, text: '', reason: 'blank' };
    if (isProtocolResidue(work, opts.replyElements))
        return { ok: false, text: '', reason: 'protocol-residue' };
    if (!LONG_TOKEN.test(work) && isDegenerate(work))
        return { ok: false, text: '', reason: 'degenerate' };
    if (DRAFT_MARK.test(work))
        return { ok: false, text: '', reason: 'draft' };
    return { ok: true, text: work, reason: '' };
}
