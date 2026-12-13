import { chatRecordRanges, contextInjectionRanges, currentPromptSources, imageHandleRanges, memoryTranscriptRanges, promptFingerprint, promptTextRanges, } from "../../../security/leak-guard.js";
import { stripMarkers } from "../context/reply-marker.js";
import { fenceRanges } from "./code-fences.js";
import { discardedElementRanges } from "../../../core/message/element/parse.js";
import { codeRanges, insideCode, toolTag, toolTextRanges, withoutToolRanges, mergeRanges, } from "./tool-ranges.js";
export { codeRanges, insideCode, hasInvalidVoiceMarkup } from "./tool-ranges.js";
export const SILENCE = '[沉默]';
const CLOCK = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
});
const DAY = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});
export function clockAt(at = Date.now()) {
    const t = Number(at);
    return CLOCK.format(new Date(Number.isFinite(t) && t > 0 ? t : Date.now()));
}
export function clockLabel(at, now = Date.now()) {
    const t = Number(at);
    const then = new Date(Number.isFinite(t) && t > 0 ? t : now);
    const cur = new Date(now);
    const day = DAY.format(then);
    if (day === DAY.format(cur))
        return clockAt(then.getTime());
    if (day === DAY.format(new Date(cur.getTime() - 86400000)))
        return `昨天 ${clockAt(then.getTime())}`;
    const sameYear = day.slice(0, 4) === DAY.format(cur).slice(0, 4);
    return `${sameYear ? '' : day.slice(0, 4) + '-'}${day.slice(5)} ${clockAt(then.getTime())}`;
}
export function stripMarkdown(text) {
    return String(text || '')
        .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        .replace(/__([^_\n]+)__/g, '$1')
        .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^\s*[-*+]\s+/gm, '')
        .replace(/^\s*>\s?/gm, '')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 $2')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
const FAKE_MEDIA_NOUN = '(?:图片|照片|相片|自拍照?|截图|图)';
const FAKE_MEDIA_TAIL = '[\\s，。！!？?、~～…]*$';
const FAKE_MEDIA_SEND = [
    new RegExp('^(?:我|这边|现在)?(?:已经|已|刚刚|刚才|刚|这就|就|先)?' +
        FAKE_MEDIA_NOUN +
        '(?:我)?' +
        '(?:已经|已|刚刚|刚才|刚)?(?:给你)?' +
        '(?:发出(?:出去|过去|给|你|给你)?(?:了|啦|哦|喔|呀|哈|呢)?(?:成功|完毕)?' +
        '|(?:发|传)出来(?:了|啦|哦|喔|呀|哈|呢)?(?:成功|完毕)?' +
        '|发送(?:出去|过去|给|你|给你)?(?:了|啦|哦|喔|呀|哈|呢|成功|完毕)?' +
        '|(?:发|传)(?:出去|过去|给你|给|你)(?:了|啦|哦|喔|呀|哈|呢)?(?:成功|完毕)?' +
        '|(?:发|传)(?:了|啦|哦|喔|呀|哈|呢)(?:出去|过去)?(?:成功|完毕)?' +
        '|(?:发|传)(?:了|啦|哦|喔|呀|哈|呢)?(?:成功|完毕)?)' +
        FAKE_MEDIA_TAIL),
    new RegExp('^(?:我)?(?:已经|已|刚刚|刚才|刚|这就|就)?(?:给你)?(?:发送|发出|发|传)(?:出去|过去)?' +
        '(?:了|过)(?:一?[张个])?(?:新(?:的)?)?' +
        FAKE_MEDIA_NOUN +
        FAKE_MEDIA_TAIL),
    new RegExp('^(?:我)?(?:已经|已|刚刚|刚才|刚|这就|就)?(?:给你)?(?:发送|发出|发|传)(?:出去|过去)?' +
        '(?:一?[张个])?(?:新(?:的)?)?' +
        FAKE_MEDIA_NOUN +
        '(?:了|啦|哦|喔|呀)' +
        FAKE_MEDIA_TAIL),
    new RegExp('^(?:我)?(?:已经|已|刚刚|刚才|刚|这就|就|先)?(?:给你)?(?:发送|发出|发|传)(?:出去|过去)?' +
        '(?:了|过)?(?:一?[张个])?(?:新(?:的)?)?' +
        FAKE_MEDIA_NOUN +
        '(?:给你|给|你)(?:了|啦|哦|喔|呀|哈|呢)?' +
        FAKE_MEDIA_TAIL),
];
const FAKE_PHOTO_ACTION = new RegExp('^(?:我)?(?:已经|已|刚刚|刚才|刚|又|才|这就|就|先)?' +
    '(?:' +
    '(?:拍照|自拍)(?:了|啦|哦|喔|呀|哈|呢)' +
    '|拍(?:(?:了|过)(?:一?[张个])?(?:新(?:的)?)?(?:的)?' +
    FAKE_MEDIA_NOUN +
    '?' +
    '|(?:一?[张个])(?:新(?:的)?)?(?:的)?' +
    FAKE_MEDIA_NOUN +
    '?' +
    '|(?:新(?:的)?)?(?:的)?' +
    FAKE_MEDIA_NOUN +
    ')' +
    '|照(?:(?:了|好|到|完)(?:一?[张个])?(?:新(?:的)?)?(?:的)?)?' +
    FAKE_MEDIA_NOUN +
    ')' +
    '(?:给你)?(?:了|啦|哦|喔|呀|哈|呢)?' +
    FAKE_MEDIA_TAIL);
const FAKE_PHOTO_DONE = new RegExp('^(?:这张|新的)?' +
    FAKE_MEDIA_NOUN +
    '(?:已经|已)?拍(?:好|完|到|了)(?:了|啦|哦|呀)?' +
    FAKE_MEDIA_TAIL);
const FAKE_PHOTO_GIVE = new RegExp('^(?:这张|新的)?' +
    FAKE_MEDIA_NOUN +
    '(?:已经|已)?拍(?:给你|给|你)(?:了|啦|哦|喔|呀|哈|呢)?' +
    FAKE_MEDIA_TAIL);
const FAKE_MEDIA_BRACKETS = [
    /[（(【]\s*([^（）()【】\n]{1,40}?)\s*[）)】]/gu,
    /\[([^\[\]\n]{1,40}?)\]/gu,
];
const isFakeMediaPhrase = (value) => FAKE_MEDIA_SEND.some((re) => re.test(value)) ||
    FAKE_PHOTO_ACTION.test(value) ||
    FAKE_PHOTO_DONE.test(value) ||
    FAKE_PHOTO_GIVE.test(value);
function fakeMediaActionRanges(raw) {
    const text = String(raw || '');
    if (!text)
        return [];
    const code = [...codeRanges(text), ...fenceRanges(text)];
    const ranges = [];
    for (const pattern of FAKE_MEDIA_BRACKETS) {
        for (const match of text.matchAll(pattern)) {
            const start = match.index;
            const end = start + match[0].length;
            if (insideCode(code, start, end))
                continue;
            if (!isFakeMediaPhrase(match[1].trim()))
                continue;
            ranges.push({ start, end });
        }
    }
    return ranges;
}
const SPECIAL_TOKEN = /<\/?[｜|]{1,2}\s*[A-Za-z_]+\s*[｜|]{1,2}[^<>]*>/g;
const CONTEXT_REF = '(?:m0\\d{3,5}|m[1-9]\\d{4,6})[a-z]{0,2}';
const REF_AT_HEAD = new RegExp(`^[ \\t]*(?:${CONTEXT_REF})[ \\t]*[，,：:、]?[ \\t]*`);
const REF_INLINE = new RegExp(`(?<![A-Za-z0-9])(?:${CONTEXT_REF})(?![A-Za-z0-9])`, 'g');
const REF_IN_BAD_TAG = new RegExp(`<reply\\s*[:：]\\s*(?:${CONTEXT_REF})\\s*>`, 'gi');
export function stripModelArtifacts(text, preserveSpacing = false) {
    const cleaned = String(text || '')
        .replace(SPECIAL_TOKEN, '')
        .replace(REF_IN_BAD_TAG, '')
        .split('\n')
        .map((line) => line.replace(REF_AT_HEAD, '').replace(REF_INLINE, ''))
        .join('\n');
    return preserveSpacing
        ? cleaned
        : cleaned
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
}
const SILENCE_MARK_SOURCE = '\\[沉默\\]|［沉默］|\\(沉默\\)|（沉默）';
const STATE_TAG = /<\/?\s*state(?=[\s/>])[^<>]*>/gi;
function stateTagRanges(raw) {
    const code = codeRanges(raw);
    const tokens = [];
    for (const m of raw.matchAll(STATE_TAG)) {
        if (insideCode(code, m.index, m.index + m[0].length))
            continue;
        tokens.push({
            start: m.index,
            end: m.index + m[0].length,
            closing: /^<\s*\//.test(m[0]),
            selfClose: /\/\s*>$/.test(m[0]),
        });
    }
    const ranges = [];
    const stack = [];
    for (const t of tokens) {
        if (t.closing) {
            const open = stack.pop();
            ranges.push({ start: open ? open.start : t.start, end: t.end });
        }
        else if (t.selfClose) {
            ranges.push({ start: t.start, end: t.end });
        }
        else {
            stack.push(t);
        }
    }
    for (const open of stack)
        ranges.push({ start: open.start, end: open.end });
    return ranges;
}
const SILENCE_MARK = new RegExp(SILENCE_MARK_SOURCE, 'g');
const SILENCE_MARK_WITH_SPACE = new RegExp(`[ \\t]*(?:${SILENCE_MARK_SOURCE})[ \\t]*`, 'g');
export function isSilence(text) {
    const t = String(text || '').trim();
    if (t === '')
        return true;
    SILENCE_MARK.lastIndex = 0;
    if (!SILENCE_MARK.test(t))
        return false;
    SILENCE_MARK.lastIndex = 0;
    return t.replace(SILENCE_MARK, '').replace(/[\s\p{P}]/gu, '') === '';
}
export function tidyPunctuation(text) {
    const raw = String(text || '');
    const tidy = (chunk) => chunk.replace(/([。！？…]+)[ \t]*[，,]+/g, '$1');
    const code = codeRanges(raw);
    if (!code.length)
        return tidy(raw);
    let out = '';
    let last = 0;
    for (const range of code) {
        out += tidy(raw.slice(last, range.start)) + raw.slice(range.start, range.end);
        last = range.end;
    }
    return out + tidy(raw.slice(last));
}
export function stripSilenceMarks(text) {
    return String(text || '').replace(SILENCE_MARK_WITH_SPACE, '');
}
function silenceMarkRanges(text) {
    const ranges = [];
    const re = new RegExp(SILENCE_MARK_WITH_SPACE.source, 'g');
    for (const m of String(text || '').matchAll(re))
        ranges.push({ start: m.index, end: m.index + m[0].length });
    return ranges;
}
const MEMO_HEADER = /[【\[]\s*(?:目的|需求|情绪|感受|类型|状态|待续|持续)\s*[】\]]/g;
function memoLeakRanges(raw) {
    const text = String(raw || '');
    const hits = [];
    for (const m of text.matchAll(MEMO_HEADER))
        hits.push({ start: m.index, end: m.index + m[0].length });
    if (hits.length < 2)
        return [];
    return [{ start: hits[0].start, end: text.length }];
}
const ACP_NAME = /acp(?=[\s/>])/i;
const ACP_PAIRED = /<\s*acp\b[^<>]*>\s*m\d{1,8}\s*(?:<\s*\/\s*acp\s*>)?[ \t]*\r?\n?/gi;
const ACP_TAG = /<\s*\/?\s*acp(?=[\s/>])[^<>]*>/gi;
const ACP_ATTR_TAIL = /(?:^|[\s(【\[])(?:=\s*"[^"]*"\s*)?(?:(?:tokens|type|time)\s*=\s*"[^"]*"\s*)+>>?/gi;
const ACP_TIME_TAIL = /(?:^|[\s(【\[])\d{1,4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s*">/g;
export function hasSuspectTagShape(text) {
    const s = String(text || '').replace(/<quote\s+id=["']-?\d+["']\s*\/>/g, '');
    return (/<\s*\/?\s*[A-Za-z][\w:-]*\s+[\w:-]+\s*=/i.test(s) || /=\s*"[^"]*"\s+[\w:-]+\s*=\s*"/i.test(s));
}
function acpLeakRanges(raw) {
    const text = String(raw || '');
    if (!text)
        return [];
    const code = codeRanges(text);
    const tagSpans = [...text.matchAll(/<[^<>]*>/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
    }));
    const inTag = (start, end) => tagSpans.some((t) => start >= t.start && end <= t.end);
    const out = [];
    const push = (start, end) => {
        if (end <= start)
            return;
        if (insideCode(code, start, end))
            return;
        out.push({ start, end });
    };
    for (const m of text.matchAll(ACP_PAIRED))
        push(m.index, m.index + m[0].length);
    for (const m of text.matchAll(ACP_TAG))
        push(m.index, m.index + m[0].length);
    for (const re of [ACP_ATTR_TAIL, ACP_TIME_TAIL]) {
        for (const m of text.matchAll(re)) {
            const lead = /^[\s(【\[]/.exec(m[0]);
            const start = m.index + (lead ? lead[0].length : 0);
            const end = m.index + m[0].length;
            if (inTag(start, end))
                continue;
            push(start, end);
        }
    }
    return out;
}
export function hasAcpResidue(text) {
    return acpLeakRanges(text).length > 0;
}
export function stripAcpLeak(text) {
    const raw = String(text || '');
    if (!raw)
        return raw;
    const ranges = acpLeakRanges(raw);
    if (!ranges.length)
        return raw;
    return withoutToolRanges(raw, mergeRanges(ranges)).trim();
}
const ZERO_WIDTH_CHARS = new Set(['\u200B', '\u200C', '\u200D', '\uFEFF', '\u2060']);
export const stripZeroWidth = (s) => {
    let out = '';
    for (const ch of String(s || ''))
        if (!ZERO_WIDTH_CHARS.has(ch))
            out += ch;
    return out;
};
export const FULLWIDTH = (s) => String(s || '').replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
export const EXPLAIN_CONTEXT = /(?:例如|比如|示例|例子|举例|解释|说明|格式|写法|怎么写|怎样写|如何写|这样写|这么写|写成|教我|模板|代码如下|代码块|演示|demo|example|提示词|标签)/i;
export const PROTO_ATTRS = /^(?:name|arguments?|input|id|callid|type|function|parameters?|parameter|prompt|content|text|json|args|new|old|value|tool|query|q)$/;
export const PROTO_NAMES = [
    'functioncalls',
    'functioncall',
    'toolcalls',
    'toolcall',
    'tooloutputs',
    'tooloutput',
    'toolsection',
    'tooluse',
    'parameter',
    'parameters',
    'invoke',
    'calls',
    'call',
    'prompt',
    'outputs',
    'output',
    'results',
    'result',
    'observations',
    'observation',
];
export function stripToolText(text) {
    const raw = String(text || '');
    return withoutToolRanges(raw, toolTextRanges(raw));
}
function visibleContent(text) {
    const content = stripMarkdown(text)
        .replace(/<\/?(?:voice|reply|at|poke|sticker|face|state)\b[^>]*>/gi, '')
        .replace(/[@＠][^\s@＠<>|｜]+/g, '')
        .replace(/\|\|\|/g, '')
        .trim();
    return isSilence(content) ? '' : content.replace(/^[\s\p{P}]*|[\s\p{P}]*$/gu, '').trim();
}
const modelElements = new Set([
    'text',
    'at',
    'image',
    'img',
    'voice',
    'audio',
    'video',
    'file',
    'sticker',
    'quote',
    'reply',
    'forward',
    'message',
    'author',
    'br',
    'translatevoice',
    'sharp',
    'emoji',
    'a',
    'b',
    'strong',
    'i',
    'em',
    'u',
    'ins',
    's',
    'del',
    'spl',
    'code',
    'sup',
    'sub',
    'p',
    'button',
]);
export function acceptsReplyElement(type, declared) {
    return modelElements.has(type) || Boolean(declared && Object.hasOwn(declared, type));
}
const retiredFaceTag = /<\/?face(?:[:：\s][^<>]*)?\/?\s*>/gi;
export function stripRetiredFaces(text) {
    if (!/<\/?face/i.test(text))
        return text;
    const code = codeRanges(text);
    return text.replace(retiredFaceTag, (tag, start) => insideCode(code, start, start + tag.length) ? tag : '');
}
function outboundMarkupRanges(raw, toolRanges, replyElements) {
    if (!raw.includes('<'))
        return [];
    const protectedRanges = [...codeRanges(raw), ...toolRanges];
    for (const m of raw.matchAll(retiredFaceTag))
        protectedRanges.push({ start: m.index, end: m.index + m[0].length });
    const controls = /<(?:at|reply|sticker)[:：][^<>]+>|<\/sticker\s*>/gi;
    for (const m of raw.matchAll(controls))
        protectedRanges.push({ start: m.index, end: m.index + m[0].length });
    const ranges = mergeRanges(protectedRanges);
    let cursor = 0, masked = '';
    for (const range of ranges) {
        masked += raw.slice(cursor, range.start) + ' '.repeat(range.end - range.start);
        cursor = range.end;
    }
    const source = masked + raw.slice(cursor);
    const discarded = discardedElementRanges(source, (type) => acceptsReplyElement(type, replyElements));
    for (const m of source.matchAll(/<\s+\/\s*[\w:-]+\s*>/g))
        discarded.push({ start: m.index, end: m.index + m[0].length });
    return discarded;
}
export function cleanOutboundText(text, { warn, promptSources, fingerprint, userText, ownerPrivate = false, allowPromptEcho = false, onPromptDecision, onRanges, replyElements, } = {}) {
    const active = currentPromptSources();
    const sources = promptSources ?? [
        ...(active?.system.values() || []),
        active?.context || '',
        ...(active?.memory || []),
    ];
    const raw = String(text || '');
    const mediaCuts = fakeMediaActionRanges(raw);
    const toolRanges = toolTextRanges(raw, { ownerPrivate });
    const contextRanges = contextInjectionRanges(raw);
    const silence = silenceMarkRanges(raw);
    const stateRanges = stateTagRanges(raw);
    const recordRanges = [...chatRecordRanges(raw), ...memoryTranscriptRanges(raw)];
    const memoRanges = memoLeakRanges(raw);
    const acpRanges = acpLeakRanges(raw);
    const imageRanges = imageHandleRanges(raw);
    const markupCuts = outboundMarkupRanges(raw, toolRanges, replyElements);
    const noiseCount = toolRanges.length +
        contextRanges.length +
        markupCuts.length +
        acpRanges.length +
        imageRanges.length;
    const tools = [
        ...toolRanges,
        ...contextRanges,
        ...silence,
        ...stateRanges,
        ...recordRanges,
        ...memoRanges,
        ...acpRanges,
        ...imageRanges,
    ].sort((a, b) => a.start - b.start || b.end - a.end);
    const baseRanges = mergeRanges([...tools, ...markupCuts, ...mediaCuts]);
    const toolClean = withoutToolRanges(raw, baseRanges);
    const prompts = (allowPromptEcho
        ? []
        : promptTextRanges(toolClean, fingerprint || promptFingerprint(sources, userText ?? active?.userText ?? ''))).sort((a, b) => a.start - b.start || b.end - a.end);
    const promptClean = withoutToolRanges(toolClean, prompts);
    const removePrompts = prompts.length && (!ownerPrivate || isSilence(visibleContent(promptClean)));
    onPromptDecision?.(Boolean(ownerPrivate && prompts.length && !removePrompts));
    let ranges = baseRanges;
    if (removePrompts) {
        const offsets = [];
        let r = 0;
        for (let i = 0; i < raw.length; i++) {
            while (r < baseRanges.length && baseRanges[r].end <= i)
                r++;
            if (r < baseRanges.length && baseRanges[r].start <= i)
                continue;
            offsets.push(i);
        }
        ranges = mergeRanges([
            ...baseRanges,
            ...prompts.map((p) => ({ start: offsets[p.start], end: offsets[p.end - 1] + 1 })),
        ]);
    }
    let clean = withoutToolRanges(raw, ranges);
    const fakeMediaOnly = mediaCuts.length > 0 && isSilence(visibleContent(withoutToolRanges(raw, mediaCuts)));
    if ((noiseCount > 0 || removePrompts || fakeMediaOnly) && isSilence(visibleContent(clean))) {
        warn?.(removePrompts
            ? '模型输出整段都是提示词复读，已拦下并按沉默处理'
            : fakeMediaOnly
                ? '模型输出整段都是假媒体动作，已拦下并按沉默处理'
                : '模型输出整段都是工具调用文字，已拦下并按沉默处理');
        clean = '';
    }
    onRanges?.(ranges);
    return stripMarkers(clean);
}
export const MAX_OUTBOUND_CHARS = 1500;
const isElementPart = (part) => Boolean(part?.attrs) && !part.data;
const partText = (part) => String((isElementPart(part) ? part.attrs.content : part.data?.text) ?? '');
const withPartText = (part, text) => isElementPart(part)
    ? { ...part, attrs: { ...part.attrs, content: text } }
    : { ...part, data: { ...part.data, text } };
export function capOutboundSegments(message, max = MAX_OUTBOUND_CHARS) {
    const total = message
        .filter((part) => part.type === 'text')
        .reduce((n, part) => n + partText(part).length, 0);
    if (total <= max)
        return { message, trimmed: false, total };
    let left = max;
    const out = [];
    for (const part of message) {
        if (part.type !== 'text') {
            out.push(part);
            continue;
        }
        if (left <= 0)
            continue;
        const keep = partText(part).slice(0, left);
        left -= keep.length;
        if (keep)
            out.push(withPartText(part, keep));
    }
    if (!out.some((part) => part.type === 'text'))
        return { message: [], trimmed: true, total };
    return { message: out, trimmed: true, total };
}
export function cleanOutboundSegments(message, options) {
    if (!message.some((part) => part.type === 'text'))
        return message;
    let raw = '';
    const spans = [];
    let prevText = false;
    for (const part of message) {
        if (part.type !== 'text') {
            prevText = false;
            continue;
        }
        if (raw && !prevText)
            raw += '\n';
        const begin = raw.length;
        raw += partText(part);
        spans.push({ start: begin, end: raw.length });
        prevText = true;
    }
    let ranges;
    const clean = cleanOutboundText(raw, {
        ...options,
        onRanges: (value) => {
            ranges = value;
        },
    });
    if (clean === raw)
        return message;
    const result = [];
    let spanIndex = 0;
    for (const part of message) {
        if (part.type !== 'text') {
            result.push(part);
            continue;
        }
        const span = spans[spanIndex++];
        const value = clean ? withoutToolRanges(raw, ranges, span.start, span.end) : '';
        if (value)
            result.push(withPartText(part, value));
    }
    return result.some((part) => part.type === 'text' ? partText(part).trim() : !['reply', 'quote', 'at'].includes(part.type))
        ? result
        : [];
}
