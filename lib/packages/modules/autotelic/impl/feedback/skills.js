import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, copyFileSync, unlinkSync, } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { readJson, writeJson } from "../../../../../src/core/store/index.js";
import { formatLocalTimestamp } from "../../../../../src/core/support/time/local-clock.js";
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const LAYERS = ['memory', 'skills', 'instinct', 'archive'];
const LAYER_PRIORITY = ['instinct', 'skills', 'archive', 'memory'];
function stampOf(d = new Date()) {
    return d.toISOString().replace(/[:.]/g, '-');
}
function slug(text, fallback = 'note') {
    const s = String(text || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/[\u4e00-\u9fa5]/g, '')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
    return ID_RE.test(s) ? s : fallback;
}
const validId = (v) => v !== undefined && v !== null && String(v).trim() && ID_RE.test(String(v)) ? String(v) : null;
function parseDoc(raw) {
    const meta = {};
    let body = String(raw || '').replace(/^﻿/, '');
    const m = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (m) {
        for (const line of m[1].split(/\r?\n/)) {
            const kv = line.match(/^(\w+):\s*(.*)$/);
            if (!kv)
                continue;
            const [, k, v] = kv;
            if (k === 'tags')
                meta.tags = v
                    .replace(/^\[|\]$/g, '')
                    .split(/[,，]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
            else if (['score', 'uses'].includes(k))
                meta[k] = v.trim() === '' ? undefined : Number(v);
            else if (k === 'stale')
                meta.stale = v.trim() === 'true';
            else
                meta[k] = v.trim();
        }
        body = body.slice(m[0].length);
    }
    return { meta, body: body.trim() };
}
function sectionOf(body, name) {
    const m = body.match(new RegExp(`##\\s*${name}[\\s\\S]*?\\n([\\s\\S]*?)(?=\\n##\\s|$)`));
    return m ? m[1].trim() : '';
}
function serialize(doc) {
    const meta = doc.meta;
    const order = [
        'id',
        'title',
        'kind',
        'tags',
        'layer',
        'score',
        'uses',
        'stale',
        'createdAt',
        'promotedAt',
        'sourceSkill',
        'source',
    ];
    const rest = Object.keys(meta).filter((k) => !order.includes(k) && meta[k] !== undefined && meta[k] !== '' && meta[k] !== false);
    const lines = ['---'];
    for (const k of [...order, ...rest]) {
        if (meta[k] === undefined || meta[k] === '' || meta[k] === false)
            continue;
        if (Array.isArray(meta[k]))
            lines.push(`${k}: [${meta[k].join(', ')}]`);
        else
            lines.push(`${k}: ${meta[k]}`);
    }
    lines.push('---', '');
    lines.push(doc.body || '');
    return lines.join('\n') + '\n';
}
function composeDoc({ meta, content, origin, kin, }) {
    const body = [
        `# ${meta.title || meta.id}`,
        '',
        '## 内容',
        String(content || '（待补）').trim(),
        '',
        '## 来历',
        String(origin || '（复盘片段提炼）').trim(),
        '',
        '## 熟练度',
        `score=${Number(meta.score ?? 0.5)}，uses=${Number(meta.uses ?? 0)}${meta.stale ? '，已标 stale（建议修订或归档）' : ''}。熟练度只认行动单真实复用终态，模型自评无权改分。`,
        '',
        '## 亲缘',
        String(kin || '（暂无亲缘记录）').trim(),
    ].join('\n');
    return { meta, body };
}
export function createSkillStore(root, opts = {}) {
    const now = opts.now || (() => Date.now());
    const distill = opts.distill || null;
    const personaFile = opts.personaFile || null;
    const log = opts.log || (() => { });
    const dirOf = (layer) => join(root, layer);
    const fileOf = (layer, id) => join(root, layer, `${id}.md`);
    const historyRoot = () => join(root, 'history', stampOf(new Date(now())));
    const indexFile = join(root, 'index.json');
    function ensure() {
        for (const l of [...LAYERS])
            mkdirSync(dirOf(l), { recursive: true });
        mkdirSync(join(root, 'history'), { recursive: true });
    }
    function snapshot(paths) {
        const list = (Array.isArray(paths) ? paths : [paths]).filter(Boolean);
        if (!list.length)
            return null;
        try {
            const stamp = historyRoot();
            let n = 0;
            for (const p of list) {
                if (!existsSync(p))
                    continue;
                const rel = p.startsWith(root) ? p.slice(root.length).replace(/^[/\\]/, '') : basename(p);
                const target = join(stamp, rel);
                mkdirSync(dirname(target), { recursive: true });
                copyFileSync(p, target);
                n++;
            }
            return n ? stamp : null;
        }
        catch (error) {
            log(`快照失败（继续主流程）：${error?.message || error}`);
            return null;
        }
    }
    function readDoc(layer, id) {
        const f = fileOf(layer, id);
        if (!existsSync(f))
            return null;
        const { meta, body } = parseDoc(readFileSync(f, 'utf8'));
        return { meta: { ...meta, id: meta.id || id }, id: meta.id || id, layer, body, file: f };
    }
    function writeDoc(layer, doc) {
        mkdirSync(dirOf(layer), { recursive: true });
        writeFileSync(fileOf(layer, doc.meta.id), serialize(doc), 'utf8');
        touchIndex();
    }
    function listDocs(layer) {
        try {
            return readdirSync(dirOf(layer))
                .filter((f) => f.endsWith('.md'))
                .map((f) => readDoc(layer, f.replace(/\.md$/, '')))
                .filter(Boolean);
        }
        catch {
            return [];
        }
    }
    function touchIndex() {
        try {
            const items = [];
            for (const layer of LAYERS)
                for (const d of listDocs(layer)) {
                    items.push({
                        id: d.meta.id,
                        layer,
                        title: d.meta.title,
                        kind: d.meta.kind,
                        tags: d.meta.tags,
                        score: d.meta.score,
                        uses: d.meta.uses,
                        stale: Boolean(d.meta.stale),
                        updatedAt: d.meta.updatedAt,
                    });
                }
            writeJson(indexFile, { updatedAt: now(), items });
        }
        catch (error) {
            log(`index.json 写不了：${error?.message || error}`);
        }
    }
    function readIndex() {
        return readJson(indexFile, { updatedAt: 0, items: [] });
    }
    function moveDoc(fromLayer, toLayer, metaPatch = {}) {
        const doc = readDoc(fromLayer, metaPatch.id);
        if (!doc)
            return null;
        const merged = { ...doc, meta: { ...doc.meta, ...metaPatch, layer: toLayer } };
        const { content, origin, kin } = {
            content: sectionOf(doc.body, '内容'),
            origin: sectionOf(doc.body, '来历'),
            kin: sectionOf(doc.body, '亲缘'),
        };
        writeDoc(toLayer, { meta: merged.meta, body: doc.body });
        try {
            unlinkSync(fileOf(fromLayer, metaPatch.id));
        }
        catch { }
        touchIndex();
        return { ...merged, content, origin, kin };
    }
    async function ingestReflection(artifact) {
        if (!artifact || typeof artifact !== 'object')
            return { ok: false, why: '复盘产物不是对象' };
        const a = artifact;
        const text = firstText(a, [
            'lesson',
            'text',
            'summary',
            'content',
            'observation',
            'note',
            'body',
        ]);
        const topic = firstText(a, ['tag', 'topic', 'theme', 'subject', 'kind', 'category']);
        const title = firstText(a, ['intentTitle', 'title', 'name']) ||
            (topic || text || '').slice(0, 30) ||
            '复盘片段';
        const id = validId(a.skillId) ||
            validId(a.roundId) ||
            slug(a.roundId || a.ticketId || topic || title, `ref-${stampOf(new Date(now())).slice(0, 16).toLowerCase()}`);
        const prev = readDoc('memory', id);
        const createdAt = prev?.meta?.createdAt || Number(a.ts) || now();
        const content = prev
            ? `${sectionOf(prev.body, '内容')}\n- ${text || JSON.stringify(a).slice(0, 400)}`
            : text || JSON.stringify(a).slice(0, 400);
        const evidence = Array.isArray(a.evidence) && a.evidence.length ? a.evidence.map(String) : [];
        const origin = evidence.length
            ? `出处观察：${evidence.join('、')}${a.ticketId ? `（行动单 ${a.ticketId}）` : ''}`
            : firstText(a, ['origin', 'source', 'why']) ||
                (prev && sectionOf(prev.body, '来历')) ||
                `复盘产物于 ${formatLocalTimestamp(createdAt)} 落入（无出处观察 id，宁存勿丢）`;
        const tags = Array.isArray(a.tags) && a.tags.length ? a.tags.map(String) : topic ? [topic] : [];
        const doc = composeDoc({
            meta: {
                id,
                title: prev?.meta?.title || title,
                kind: topic || prev?.meta?.kind,
                tags: [...new Set([...(prev?.meta?.tags || []), ...tags])],
                layer: 'memory',
                score: prev?.meta?.score ?? 0.5,
                uses: prev?.meta?.uses ?? 0,
                createdAt,
                updatedAt: now(),
                ticketId: a.ticketId,
                roundId: a.roundId,
                finalStatus: a.finalStatus,
                ownerResponse: a.ownerResponse,
                source: 'reflection',
            },
            content,
            origin,
        });
        try {
            writeDoc('memory', doc);
        }
        catch (error) {
            return { ok: false, why: `写不了：${error?.message || error}` };
        }
        const promoted = await tryMaybePromote(id);
        return { ok: true, id, promoted };
    }
    const firstText = (a, keys) => {
        for (const k of keys) {
            const v = a[k];
            if (typeof v === 'string' && v.trim())
                return v.trim();
            if (Array.isArray(v) && v.length && typeof v[0] === 'string')
                return v.join('；');
        }
        return '';
    };
    async function recordOutcome(a, b, c) {
        const o = typeof a === 'object' && a !== null ? a : { skillId: a, status: b, ownerResponse: c };
        const status = String(o.status || '').toLowerCase();
        if (!['done', 'failed', 'aborted'].includes(status))
            return { ok: false, why: `终态「${o.status}」不认（只认 done/failed/aborted）` };
        void o.score;
        const failed = status === 'failed' ||
            ['ignored', 'perfunctory'].includes(String(o.ownerResponse || '').toLowerCase());
        if (status === 'aborted')
            return { ok: true, why: 'aborted 不计分不计次' };
        const id = o.skillId
            ? String(o.skillId)
            : o.tag || o.kind
                ? findIdByTopic(o.tag || o.kind)
                : null;
        if (!id)
            return { ok: false, why: '没有 skillId/tag，这笔终态落不到任何条目上' };
        for (const layer of LAYER_PRIORITY) {
            const doc = readDoc(layer, id);
            if (!doc)
                continue;
            const before = { score: doc.meta.score ?? 0.5, uses: doc.meta.uses ?? 0 };
            const after = {
                score: Math.max(-1, Math.min(1, failed ? before.score - 0.2 : before.score + 0.1)),
                uses: before.uses + 1,
            };
            const stale = after.score < 0.3 && after.uses >= 3;
            const files = [doc.file];
            const patch = {
                score: Number(after.score.toFixed(4)),
                uses: after.uses,
                stale: stale || undefined,
                updatedAt: now(),
            };
            if (layer === 'instinct' || layer === 'archive') {
                writeDoc(layer, { meta: { ...doc.meta, ...patch }, body: doc.body });
                touchIndex();
                return { ok: true, stale };
            }
            snapshot(files);
            writeDoc(layer, { meta: { ...doc.meta, ...patch }, body: doc.body });
            const promoted = await tryMaybePromote(id, { fromOutcome: true, failed });
            touchIndex();
            return { ok: true, promoted, stale };
        }
        if (o.tag || o.kind) {
            await ingestReflection({
                topic: o.tag || o.kind,
                text: `行动单真实复用终态 ${status}，立为候选经验`,
                id: undefined,
            });
            return { ok: true, why: '库里没有同名条目，已按终态立了候选记忆' };
        }
        return { ok: false, why: '库里没有这个条目' };
    }
    function findIdByTopic(topic) {
        const t = String(topic || '').toLowerCase();
        for (const layer of LAYERS) {
            const hit = listDocs(layer).find((d) => d.meta.kind === t || (d.meta.tags || []).map((x) => String(x).toLowerCase()).includes(t));
            if (hit)
                return hit.meta.id;
        }
        return null;
    }
    let promotionTail = Promise.resolve();
    function queuePromotion(work) {
        const pending = promotionTail.then(work).catch((error) => {
            log(`晋升检查失败：${error?.message || error}`);
            return null;
        });
        promotionTail = pending;
        return pending;
    }
    async function tryMaybePromote(id, options) {
        return (await queuePromotion(() => checkPromotion(id, options))) || [];
    }
    async function checkPromotion(memoryId, { fromOutcome = false, failed = false } = {}) {
        const promoted = [];
        const seed = readDoc('memory', memoryId);
        if (seed) {
            const topic = seed.meta.kind || (seed.meta.tags || [])[0];
            const sameTopic = topic
                ? listDocs('memory').filter((d) => d.meta.kind === topic || (d.meta.tags || []).includes(topic))
                : [seed];
            const reuseSuccess = fromOutcome === true && !failed;
            if (sameTopic.length >= 3 || reuseSuccess) {
                const p = await promoteMemoryToSkill(sameTopic.length >= 3 ? sameTopic : [seed]);
                if (p)
                    promoted.push(`memory→skills:${p}`);
            }
        }
        for (const id of new Set([memoryId, ...promoted.map((p) => p.split(':')[1] || '')].filter(Boolean))) {
            const s = readDoc('skills', id);
            if (s && (s.meta.uses ?? 0) >= 5 && (s.meta.score ?? 0) >= 0.8) {
                const p = promoteSkillToInstinct(id);
                if (p)
                    promoted.push(`skills→instinct:${id}`);
            }
        }
        return promoted;
    }
    async function promoteMemoryToSkill(entries) {
        if (!entries.length)
            return null;
        const files = entries.map((e) => e.file);
        snapshot(files);
        const topic = entries[0].meta.kind || (entries[0].meta.tags || [])[0] || entries[0].meta.id;
        let distilled = null;
        try {
            distilled = distill
                ? await distill(entries.map((e) => ({
                    id: e.meta.id,
                    title: e.meta.title,
                    kind: e.meta.kind,
                    tags: e.meta.tags,
                    content: sectionOf(e.body, '内容'),
                    origin: sectionOf(e.body, '来历'),
                })))
                : null;
        }
        catch (error) {
            log(`提炼调用失败，走模板兜底：${error?.message || error}`);
        }
        if (entries.some((entry) => readDoc('memory', entry.meta.id)?.body !== entry.body))
            return null;
        const first = Array.isArray(distilled) ? distilled[0] : null;
        const id = validId(first?.id) ||
            slug(topic, '') ||
            validId(entries[0].meta.id) ||
            `skill-${stampOf(new Date(now())).slice(8, 20).toLowerCase()}`;
        const meta = {
            id,
            title: String(first?.title || entries[0].meta.title || topic).slice(0, 80),
            kind: topic,
            tags: [
                ...new Set([...(first?.tags || entries.flatMap((e) => e.meta.tags || [])), topic].filter(Boolean)),
            ],
            layer: 'skills',
            score: 0.5,
            uses: 0,
            createdAt: now(),
            updatedAt: now(),
            sourceSkill: entries.map((e) => e.meta.id).join(','),
            source: 'promoted:memory',
        };
        const doc = composeDoc({
            meta,
            content: first?.content || mergeContents(entries),
            origin: `由记忆层 ${meta.sourceSkill} 于 ${formatLocalTimestamp(now())} 提炼晋升（同主题 ${entries.length} 条或真实复用成功）`,
            kin: `亲缘记忆：${meta.sourceSkill}`,
        });
        try {
            writeDoc('skills', doc);
        }
        catch (error) {
            log(`技能层写不了：${error?.message || error}`);
            return null;
        }
        for (const e of entries) {
            try {
                unlinkSync(e.file);
            }
            catch { }
        }
        touchIndex();
        return id;
    }
    const mergeContents = (entries) => entries.map((e) => `- ${sectionOf(e.body, '内容').split('\n')[0]}`).join('\n');
    function promoteSkillToInstinct(skillId) {
        const doc = readDoc('skills', skillId);
        if (!doc)
            return null;
        snapshot([doc.file, ...(personaFile && existsSync(personaFile) ? [personaFile] : [])]);
        moveDoc('skills', 'instinct', {
            id: skillId,
            layer: 'instinct',
            promotedAt: now(),
            updatedAt: now(),
            source: doc.meta.source,
        });
        touchIndex();
        if (personaFile)
            writeInstinctAddon(personaFile, doc.meta.id, doc.meta.title, sectionOf(doc.body, '内容'));
        return skillId;
    }
    const ADDON_START = (id) => `<!-- instinct:${id} start -->`;
    const ADDON_END = `<!-- instinct:end -->`;
    function addonText(id, title, content) {
        return [
            ADDON_START(id),
            `【本能·${title}】（本段由本能层自动晋升写入，score/uses 见技能库 instinct/）`,
            String(content || '').trim(),
            ADDON_END,
        ].join('\n');
    }
    function writeInstinctAddon(file, id, title, content) {
        try {
            const prev = existsSync(file) ? readFileSync(file, 'utf8') : '';
            const re = new RegExp(`${ADDON_START(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${ADDON_END}\\n?`, 'g');
            const next = prev.replace(re, '').trimEnd() + '\n\n' + addonText(id, title, content) + '\n';
            writeFileSync(file, next, 'utf8');
        }
        catch (error) {
            log(`人格卡附加段写不了（只影响附加段）：${error?.message || error}`);
        }
    }
    function stripInstinctAddons(file) {
        if (!existsSync(file))
            return false;
        const raw = readFileSync(file, 'utf8');
        const next = raw.replace(new RegExp(`<!-- instinct:[^\\n]*start -->[\\s\\S]*?<!-- instinct:end -->\\n?`, 'g'), '');
        if (next === raw)
            return false;
        writeFileSync(file, next, 'utf8');
        return true;
    }
    function suggestStale() {
        return LAYERS.flatMap((l) => listDocs(l))
            .filter((d) => (d.meta.score ?? 0.5) < 0.3 && (d.meta.uses ?? 0) >= 3 && d.layer !== 'archive')
            .map((d) => ({
            id: d.meta.id,
            layer: d.layer,
            score: d.meta.score,
            uses: d.meta.uses,
            advice: '建议修订（先快照）或归档保历史',
        }));
    }
    function archive(id) {
        for (const layer of LAYER_PRIORITY) {
            if (layer === 'archive')
                continue;
            const doc = readDoc(layer, id);
            if (!doc)
                continue;
            snapshot([doc.file]);
            moveDoc(layer, 'archive', { id, archivedAt: now(), updatedAt: now() });
            if (layer === 'instinct' && personaFile) {
                snapshot([personaFile]);
                stripInstinctAddons(personaFile);
            }
            touchIndex();
            return { ok: true, from: layer };
        }
        return { ok: false, why: '没有这个条目' };
    }
    function revise(id, { content, title } = {}) {
        for (const layer of LAYERS) {
            const doc = readDoc(layer, id);
            if (!doc)
                continue;
            snapshot([doc.file]);
            const kin = sectionOf(doc.body, '亲缘');
            const meta = {
                ...doc.meta,
                title: title || doc.meta.title,
                updatedAt: now(),
                stale: undefined,
            };
            const body = composeDoc({
                meta,
                content: content || sectionOf(doc.body, '内容'),
                origin: sectionOf(doc.body, '来历'),
                kin,
            }).body;
            writeDoc(layer, { meta, body });
            if (layer === 'instinct' && personaFile)
                writeInstinctAddon(personaFile, id, meta.title, content || sectionOf(body, '内容'));
            touchIndex();
            return { ok: true };
        }
        return { ok: false, why: '没有这个条目' };
    }
    function listSnapshots() {
        try {
            return readdirSync(join(root, 'history')).sort().reverse();
        }
        catch {
            return [];
        }
    }
    function rollback(stamp) {
        const base = join(root, 'history', String(stamp));
        if (!existsSync(base))
            return { ok: false, why: '没有这个快照' };
        let n = 0;
        const walk = (dir, rel) => {
            for (const e of readdirSync(dir, { withFileTypes: true })) {
                if (e.isDirectory())
                    walk(join(dir, e.name), join(rel, e.name));
                else {
                    const target = join(root, rel, e.name);
                    mkdirSync(dirname(target), { recursive: true });
                    copyFileSync(join(dir, e.name), target);
                    n++;
                }
            }
        };
        walk(base, '');
        touchIndex();
        return { ok: true, restored: n };
    }
    function resolveMethod(tag, want = {}) {
        const pool = [...listDocs('instinct'), ...listDocs('skills')].filter((d) => d.layer !== 'archive');
        const wantKind = String(want.kind || tag || '').toLowerCase();
        const exact = pool
            .filter((d) => (d.meta.kind || '').toLowerCase() === wantKind)
            .sort((a, b) => (b.meta.score ?? 0) - (a.meta.score ?? 0))[0];
        if (exact)
            return { mode: 'kind', doc: exact };
        const words = [
            ...(Array.isArray(want.keywords) ? want.keywords : []),
            String(want.text || want.want || ''),
        ]
            .flatMap((s) => String(s || '')
            .toLowerCase()
            .split(/[\s，。,.;；、]+/))
            .filter((w) => w.length >= 2);
        if (words.length) {
            const scored = pool
                .map((d) => {
                const hay = `${(d.meta.tags || []).join(' ')} ${d.meta.title || ''} ${d.meta.kind || ''} ${d.body}`.toLowerCase();
                return { d, n: words.filter((w) => hay.includes(w)).length };
            })
                .sort((a, b) => b.n - a.n)[0];
            if (scored && scored.n > 0)
                return { mode: 'match', doc: scored.d };
        }
        return null;
    }
    ensure();
    touchIndex();
    return {
        ingestReflection,
        recordOutcome,
        promoteMemoryToSkill: (entries) => queuePromotion(() => promoteMemoryToSkill(entries.map((entry) => readDoc('memory', entry.meta.id)).filter(Boolean))),
        promoteSkillToInstinct,
        suggestStale,
        archive,
        revise,
        listSnapshots,
        rollback,
        resolveMethod,
        get: (id) => {
            for (const l of LAYER_PRIORITY) {
                const d = readDoc(l, id);
                if (d)
                    return d;
            }
            return null;
        },
        list: (layer) => (LAYERS.includes(layer) ? listDocs(layer) : LAYERS.flatMap(listDocs)),
        index: readIndex,
        addonText,
        stripInstinctAddons,
    };
}
const MAX_CODE = 256 * 1024;
export function createSkills(dir) {
    const fileOf = (id) => join(dir, 'skills', id, 'manifest.json');
    function save({ id, title = '', script }) {
        const key = String(id || '').trim();
        if (!ID_RE.test(key))
            return { ok: false, why: `技能 id「${key}」不对：小写字母开头，小写字母/数字/-，2~40 字` };
        if (typeof script !== 'string' || !script.trim())
            return { ok: false, why: '脚本是空的' };
        if (script.length > MAX_CODE)
            return { ok: false, why: '脚本太大（>256KB）' };
        const prev = readJson(fileOf(key), null);
        const manifest = {
            id: key,
            title: String(title || prev?.title || key).slice(0, 80),
            script,
            status: 'candidate',
            streak: { ok: 0, fail: 0 },
            runs: (prev?.runs || []).slice(-40),
            createdAt: prev?.createdAt || Date.now(),
            updatedAt: Date.now(),
        };
        try {
            mkdirSync(join(dir, 'skills', key), { recursive: true });
            writeJson(fileOf(key), manifest);
        }
        catch (error) {
            return { ok: false, why: `写不了：${error?.message || error}` };
        }
        return { ok: true, manifest };
    }
    function get(id) {
        return readJson(fileOf(String(id || '').trim()), null);
    }
    function recordRun(id, ok) {
        const key = String(id || '').trim();
        const m = get(key);
        if (!m)
            return { status: 'missing', changed: false, why: '没有这个技能' };
        m.runs = [...(m.runs || []), { at: Date.now(), ok: Boolean(ok) }].slice(-40);
        m.streak = m.streak || { ok: 0, fail: 0 };
        if (ok) {
            m.streak.ok += 1;
            m.streak.fail = 0;
            if (m.status === 'retired')
                m.status = 'candidate';
            if (m.streak.ok >= 2 && m.status === 'candidate') {
                m.status = 'learned';
                m.why = `连续复现 ${m.streak.ok} 次成功，算学会了`;
            }
        }
        else {
            m.streak.fail += 1;
            m.streak.ok = 0;
            if (m.status === 'learned' && m.streak.fail >= 3) {
                m.status = 'candidate';
                m.why = '连续失败 3 次，降回候选';
            }
            else if (m.status === 'candidate' && m.streak.fail >= 3) {
                m.status = 'retired';
                m.why = '连续失败 3 次，退役（想重学就重新保存）';
            }
        }
        m.updatedAt = Date.now();
        try {
            writeJson(fileOf(key), m);
        }
        catch (error) {
            return { status: m.status, changed: false, why: error?.message };
        }
        return { status: m.status, changed: true, why: m.why };
    }
    function list() {
        const out = [];
        try {
            for (const d of readdirSync(join(dir, 'skills'))) {
                const m = get(d);
                if (m)
                    out.push({
                        id: m.id,
                        title: m.title,
                        status: m.status,
                        streak: m.streak,
                        runs: (m.runs || []).length,
                        updatedAt: m.updatedAt,
                    });
            }
        }
        catch { }
        return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    return { save, get, recordRun, list };
}
const NAMED_APPLY_RE = /\bexport\s+(?:async\s+)?function\s+apply\b|\bexport\s+(?:const|let|var)\s+apply\b|\bexport\s*\{[^}]*\bapply\b[^}]*\}/;
export function writeUserModule({ dir, id, code }) {
    const key = String(id || '').trim();
    if (!ID_RE.test(key))
        return { ok: false, why: `模块 id「${key}」不对：小写字母开头，小写字母/数字/-，2~40 字` };
    if (typeof code !== 'string' || !NAMED_APPLY_RE.test(code)) {
        return {
            ok: false,
            why: '单文件脚本必须使用 ESM 具名导出 apply(ctx, config)（例如 `export function apply(ctx, config) { ... }`）',
        };
    }
    if (code.length > MAX_CODE)
        return { ok: false, why: '模块太大（>256KB）' };
    if (/from\s+['"](\.\.\/)+/.test(code))
        return { ok: false, why: '不许 import 用户模块目录外面的东西（写不到框架，src/ 对她锁死）' };
    const file = join(dir, `${key}.js`);
    try {
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, code, 'utf8');
    }
    catch (error) {
        return { ok: false, why: `写不了：${error?.message || error}` };
    }
    return {
        ok: true,
        file,
        note: '几秒后自动热加载；同名内置被替换时写坏了会回退内置，全新 id 写坏了只是这个模块不可用（面板「已安装」看报错）',
    };
}
