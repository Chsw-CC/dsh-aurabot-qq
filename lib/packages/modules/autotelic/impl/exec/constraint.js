import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const MAX_RULE_LEN = 500;
const PROHIBITION_RE = /^(?:请)?(?:千万)?(?:一定)?(?:绝对)?(?:不要|不许|不得|不准|不可以|禁止|严禁|别|勿|避免)+/;
export function parseConstraintRules(text) {
    const rules = [];
    let skipped = 0;
    const lines = String(text ?? '').split(/\r?\n/);
    for (const line of lines) {
        let s = String(line).trim();
        if (!s || s.startsWith('#'))
            continue;
        let tag = '';
        const m = s.match(/^\[([^\]]{1,20})\]\s*/);
        if (m) {
            tag = m[1];
            s = s.slice(m[0].length).trim();
        }
        if (!s || s.length > MAX_RULE_LEN) {
            skipped++;
            continue;
        }
        rules.push({ index: rules.length + 1, tag, text: s });
    }
    return { rules, skipped, raw: String(text ?? '') };
}
export function rulesText(rules) {
    return (rules || []).map((r) => `- ${r.text}`).join('\n');
}
export function ruleKeywords(ruleText) {
    const core = String(ruleText || '').replace(PROHIBITION_RE, '');
    const segs = core
        .split(/[，。！？、；：,.!?;:\s（）()"「」'']+/)
        .map((s) => s.trim())
        .filter((s) => [...s].length >= 2);
    return segs.length ? segs : [String(ruleText || '').trim()].filter(Boolean);
}
const normalize = (s) => String(s || '')
    .toLowerCase()
    .replace(/\s+/g, '');
export function check(rules, intent) {
    const it = intent || {};
    const haystack = normalize([
        it.title,
        it.reason,
        it.tag,
        it.want,
        ...(Array.isArray(it.steps) ? it.steps.map((s) => s?.desc) : []),
    ].join('\n'));
    const hits = [];
    for (const rule of rules || []) {
        const core = String(rule.text || '').replace(PROHIBITION_RE, '');
        const chars = [...normalize(core)];
        let hit = false;
        if (chars.length <= 2) {
            hit = chars.length > 0 && haystack.includes(chars.join(''));
        }
        else {
            const need = chars.length <= 4 ? 1 : 2;
            let n = 0;
            for (let i = 0; i < chars.length - 1; i++) {
                if (haystack.includes(chars[i] + chars[i + 1]))
                    n++;
                if (n >= need) {
                    hit = true;
                    break;
                }
            }
        }
        if (hit)
            hits.push({ index: rule.index, text: rule.text, keyword: core });
    }
    return { vetoed: hits.length > 0, hits };
}
export function createConstraintWatcher({ file, now = () => Date.now(), onAudit = null, } = {}) {
    let lastText = null;
    async function readText() {
        try {
            return String(await readFile(file, 'utf8'));
        }
        catch {
            return '';
        }
    }
    async function readState() {
        try {
            return JSON.parse(await readFile(`${file}.state.json`, 'utf8'));
        }
        catch {
            return null;
        }
    }
    async function writeState(text, at) {
        await writeFile(`${file}.state.json`, JSON.stringify({
            hash: createHash('sha256').update(text).digest('hex').slice(0, 24),
            text,
            at,
        }), 'utf8');
    }
    return {
        async load() {
            const text = await readText();
            const parsed = parseConstraintRules(text);
            return { ...parsed, text };
        },
        async detectChange() {
            const text = await readText();
            const state = await readState();
            if (lastText === null)
                lastText = state?.text ?? text;
            if (!state && lastText === text) {
                try {
                    await writeState(text, now());
                }
                catch { }
                return { changed: false };
            }
            if (text === lastText)
                return { changed: false };
            const prevRules = parseConstraintRules(lastText).rules.map((r) => r.text);
            const curr = parseConstraintRules(text);
            const currTexts = curr.rules.map((r) => r.text);
            const event = {
                kind: 'constraint-changed',
                at: now(),
                observation: {
                    id: `obs:constraint:${now()}`,
                    text: '主人改了规矩',
                    detail: curr.rules.length ? rulesText(curr.rules) : '（约束被清空）',
                    source: 'constraint',
                },
                added: currTexts.filter((t) => !prevRules.includes(t)),
                removed: prevRules.filter((t) => !currTexts.includes(t)),
            };
            lastText = text;
            try {
                await writeState(text, event.at);
            }
            catch { }
            try {
                onAudit?.({
                    kind: 'autotelic/constraint-changed',
                    args: { added: event.added.length, removed: event.removed.length },
                    outcome: '主人改了规矩',
                });
            }
            catch { }
            return { changed: true, event };
        },
    };
}
