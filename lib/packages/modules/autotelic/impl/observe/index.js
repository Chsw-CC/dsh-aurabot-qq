import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { isSharedRoom, sameRoomKind } from "../../../../../src/core/bot/room.js";
import { DEFAULT_TAGS, isValidTag } from "../feedback/tags.js";
export const OBSERVE_SOURCES = ['chat', 'emotion', 'activity', 'note'];
const CORRECTION_RES = [
    /(?:^|[，。！？,.!?\s])(?:别|不要?再?|不许|不准)\s*(?:再)?(?:做|弄|搞|玩|刷|提|说|聊|碰)\s*([^\s，。！？,.!?了啦吧哦]{1,16})/,
    /(?:^|[，。！？,.!?\s])别\s*([^\s，。！？,.!?]{1,16}?)了(?:[，。！？,.!?]|$)/,
];
export function matchCorrection(text) {
    const s = String(text ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!s)
        return null;
    for (const re of CORRECTION_RES) {
        const m = re.exec(s);
        if (m) {
            const target = String(m[1] || '')
                .replace(/[了啦吧哦]+$/, '')
                .replace(/^再/, '')
                .trim();
            if (target)
                return { target, phrase: m[0].trim() };
        }
    }
    return null;
}
export function salienceOf(text) {
    const s = String(text ?? '').trim();
    if (!s)
        return 0;
    if (matchCorrection(s))
        return 1;
    let v = 0.15;
    if (s.length >= 8)
        v += 0.1;
    if (s.length >= 20)
        v += 0.1;
    if (/[？?]/.test(s))
        v += 0.15;
    if (/帮|想要|喜欢|讨厌|烦|忙|累|难过|开心|记住|别忘了/.test(s))
        v += 0.25;
    return Math.min(1, Math.round(v * 100) / 100);
}
export function createObserve({ file, now = () => Date.now(), tagsOf = () => DEFAULT_TAGS, minSalience = 0.2, flushMs = 5000, maxBuffer = 64, maxText = 300, hooks = {}, } = {}) {
    const fileOf = () => (typeof file === 'function' ? file() : file);
    const write = hooks.write || ((f, text) => appendFileSync(f, text, 'utf8'));
    const schedule = hooks.schedule ||
        ((fn, ms) => {
            const t = setTimeout(fn, ms);
            t.unref?.();
            return () => clearTimeout(t);
        });
    let buffer = [];
    let cancelFlush = null;
    function flush() {
        if (cancelFlush) {
            cancelFlush();
            cancelFlush = null;
        }
        if (!buffer.length)
            return;
        const batch = buffer;
        buffer = [];
        const f = fileOf();
        if (!f)
            return;
        try {
            write(f, batch.map((r) => JSON.stringify(r)).join('\n') + '\n');
        }
        catch (error) {
            buffer = [...batch, ...buffer];
            hooks.onError?.(error);
        }
    }
    function scheduleFlush() {
        if (cancelFlush)
            return;
        cancelFlush = schedule(() => {
            cancelFlush = null;
            flush();
        }, flushMs);
    }
    function append({ source, tag, text, salience, ts } = {}) {
        if (!OBSERVE_SOURCES.includes(source))
            return { ok: false, reason: 'bad-source' };
        const tags = tagsOf() || DEFAULT_TAGS;
        const t = String(tag ?? '').trim();
        if (!isValidTag(t, tags))
            return { ok: false, reason: 'bad-tag' };
        const body = String(text ?? '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxText);
        if (!body)
            return { ok: false, reason: 'empty-text' };
        const sal = Math.max(0, Math.min(1, Number(salience ?? salienceOf(body))));
        if (sal < minSalience)
            return { ok: false, reason: 'low-salience' };
        const row = {
            id: randomUUID(),
            ts: Number(ts) || now(),
            source,
            tag: t,
            text: body,
            salience: sal,
        };
        buffer.push(row);
        if (buffer.length >= maxBuffer)
            flush();
        else
            scheduleFlush();
        return { ok: true, row };
    }
    function observeCorrection(text, { tag = '', source = 'chat' } = {}) {
        const hit = matchCorrection(text);
        if (!hit)
            return null;
        const tags = tagsOf() || DEFAULT_TAGS;
        const rowTag = isValidTag(tag, tags) ? tag : isValidTag('牵挂', tags) ? '牵挂' : tags[0];
        const r = append({ source: 'note', tag: rowTag, text: `主人纠偏：${hit.phrase}`, salience: 1 });
        if (r.ok)
            hooks.onCorrection?.({
                target: hit.target,
                tag: rowTag,
                text: String(text ?? ''),
                row: r.row,
            });
        return { ...hit, result: r };
    }
    function readAll() {
        flush();
        const f = fileOf();
        if (!f || !existsSync(f))
            return [];
        const out = [];
        for (const line of readFileSync(f, 'utf8').split('\n')) {
            const s = line.trim();
            if (!s)
                continue;
            try {
                out.push(JSON.parse(s));
            }
            catch {
                hooks.onError?.(new Error(`坏行：${s.slice(0, 40)}`));
            }
        }
        return out;
    }
    function list({ since = 0, until = Number.POSITIVE_INFINITY, source = '', tag = '', limit = 200, } = {}) {
        const rows = readAll().filter((r) => r &&
            r.ts >= since &&
            r.ts <= until &&
            (!source || r.source === source) &&
            (!tag || r.tag === tag));
        return rows.length > limit ? rows.slice(-limit) : rows;
    }
    function byTag(tag, opts = {}) {
        return list({ ...opts, tag });
    }
    function stats() {
        const rows = readAll();
        const bySource = {};
        const byTag = {};
        let lastTs = 0;
        for (const r of rows) {
            bySource[r.source] = (bySource[r.source] || 0) + 1;
            byTag[r.tag] = (byTag[r.tag] || 0) + 1;
            if (r.ts > lastTs)
                lastTs = r.ts;
        }
        return { total: rows.length, bySource, byTag, lastTs };
    }
    function dispose() {
        flush();
    }
    return { append, observeCorrection, flush, list, byTag, stats, dispose };
}
export function createEmotionBridge({ fetchEmotions = null, observe }) {
    function collect(now = Date.now()) {
        if (typeof fetchEmotions !== 'function')
            return { ok: false, reason: 'not-wired' };
        let items = [];
        try {
            items = fetchEmotions() || [];
        }
        catch {
            return { ok: false, reason: 'fetch-failed' };
        }
        const written = [];
        for (const it of items) {
            const r = observe.append({
                source: 'emotion',
                tag: it?.tag || '牵挂',
                text: String(it?.text || ''),
                salience: it?.salience ?? 0.6,
                ts: it?.ts || now,
            });
            if (r.ok)
                written.push(r.row);
        }
        return { ok: true, written };
    }
    return { collect };
}
export function createChatCollector({ hub, identity, observe, now = () => Date.now(), days = 2, seenLimit = 60_000, }) {
    const seen = [];
    const seenSet = new Set();
    function markSeen(key) {
        if (seenSet.has(key))
            return false;
        seenSet.add(key);
        seen.push(key);
        if (seen.length > seenLimit) {
            for (const old of seen.splice(0, seen.length - seenLimit))
                seenSet.delete(old);
        }
        return true;
    }
    function collect() {
        const ownerId = identity?.owner?.() || '';
        if (!ownerId)
            return { scanned: 0, written: 0, corrections: 0 };
        let scanned = 0;
        let written = 0;
        let corrections = 0;
        let dayList = [];
        try {
            dayList = hub.chatLogDays();
        }
        catch {
            return { scanned, written, corrections };
        }
        for (const day of dayList.slice(-days)) {
            let entries = [];
            try {
                entries = hub.chatLogOf(day);
            }
            catch {
                continue;
            }
            for (const e of entries) {
                if (!e?.chatId || e.forgottenAt)
                    continue;
                if (e.who === 'bot')
                    continue;
                const text = String(e.text || '').trim();
                if (!text)
                    continue;
                scanned += 1;
                const key = `${e.chatId}|${e.t}|${e.who}`;
                if (!markSeen(key))
                    continue;
                const isGroup = isSharedRoom(e.chatId) || String(e.chatId).startsWith('group:');
                const isOwnerPriv = sameRoomKind(e.chatId, 'private', ownerId);
                if (!isOwnerPriv && !isGroup)
                    continue;
                if (isOwnerPriv && observe.observeCorrection(text)) {
                    corrections += 1;
                    written += 1;
                    continue;
                }
                const tag = /想|懂|为什么|怎么/.test(text)
                    ? '好奇'
                    : /帮|忙|累|烦|难过|喜欢|别忘了|记住/.test(text)
                        ? '牵挂'
                        : '生活';
                const r = observe.append({
                    source: 'chat',
                    tag,
                    text,
                    salience: salienceOf(text),
                    ts: Number(e.t) || now(),
                });
                if (r.ok)
                    written += 1;
            }
        }
        return { scanned, written, corrections };
    }
    return { collect };
}
