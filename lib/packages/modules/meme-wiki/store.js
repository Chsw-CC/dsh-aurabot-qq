import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { writeJson } from "../../../src/core/store/index.js";
import { compactTerm, indexKey, scoreKeyMatch } from "./pinyin.js";
const BUILTIN_SAMPLES = [
    {
        title: '赛博考古',
        aliases: ['网络考古'],
        keywords: ['考古', '旧帖'],
        tags: ['网络行为'],
        summary: '翻找旧帖、旧视频或早年的网络作品，了解当时流行的事。',
        source: 'builtin',
    },
    {
        title: '电子榨菜',
        aliases: ['下饭视频'],
        keywords: ['榨菜', '下饭'],
        tags: ['生活'],
        summary: '吃饭时用来佐餐的轻松视频、节目或其他内容。',
        source: 'builtin',
    },
    {
        title: '叠甲',
        aliases: ['提前声明', '免责声明'],
        keywords: ['防杠', '叠甲'],
        tags: ['讨论'],
        summary: '发表观点前先说明适用范围或例外，避免别人误解自己的立场。',
        source: 'builtin',
    },
];
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
export const MAX_ENTRIES = 20000;
const clean = (value, size) => typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, ' ')
        .trim()
        .slice(0, size)
    : '';
function cleanList(raw, maxItems = 12, itemSize = 64) {
    const arr = Array.isArray(raw) ? raw : clean(raw, 1800).split(/[,，、;；]/u);
    return [...new Set(arr.map((item) => clean(item, itemSize)).filter(Boolean))].slice(0, maxItems);
}
export function normalizeEntries(rows, defaultSource = 'import') {
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ENTRIES) {
        throw Error(`请选择包含 1 至 ${MAX_ENTRIES} 条记录的词库。`);
    }
    const seen = new Set();
    const out = [];
    for (let idx = 0; idx < rows.length; idx++) {
        const row = (rows[idx] || {});
        const title = clean(row.title, 96);
        const summary = clean(row.summary, 1000) ||
            clean(row.content_preview, 1000) ||
            clean(row.usage, 1000) ||
            clean(row.origin, 1000);
        if (!title || !summary)
            continue;
        const key = compactTerm(title);
        if (!key || seen.has(key))
            continue;
        seen.add(key);
        const source = (['builtin', 'cloud', 'manual', 'import', 'moegirl'].includes(String(row.source))
            ? String(row.source)
            : defaultSource);
        out.push({
            title,
            summary,
            aliases: cleanList(row.aliases),
            keywords: cleanList(row.keywords),
            tags: cleanList(row.tags),
            source,
            slug: clean(row.slug, 128) || undefined,
            updatedAt: clean(row.updatedAt ?? row.updated_at, 64) || undefined,
        });
    }
    if (!out.length)
        throw Error('未解析出有效词条（每条须包含 title 和 summary）。');
    return out;
}
function readSqliteRows(bytes) {
    const dir = mkdtempSync(join(tmpdir(), 'aurabot-memewiki-'));
    const file = join(dir, 'import.db');
    try {
        writeFileSync(file, bytes);
        const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
        try {
            db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY');
            const table = db
                .prepare("SELECT type FROM pragma_table_list WHERE schema='main' AND name='memes'")
                .get();
            if (table?.type !== 'table')
                throw Error('SQLite 词库缺少普通数据表 memes。');
            const columns = new Set(db.prepare('PRAGMA main.table_info(memes)').all().map((row) => row.name));
            if (!columns.has('title') || !['summary', 'usage', 'origin'].some((k) => columns.has(k))) {
                throw Error('memes 表缺少标题或释义字段。');
            }
            const fields = Object.entries({
                title: 96,
                aliases: 1800,
                summary: 1000,
                usage: 1000,
                origin: 1000,
            })
                .filter(([k]) => columns.has(k))
                .map(([k, n]) => `substr(${k},1,${n}) AS ${k}`);
            return db
                .prepare(`SELECT ${fields.join(',')} FROM main.memes LIMIT ${MAX_ENTRIES + 1}`)
                .all();
        }
        finally {
            db.close();
        }
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
function buildIndex(list) {
    return list.map((entry) => ({
        entry,
        key: compactTerm(entry.title),
        titleKey: indexKey(entry.title),
        aliasKeys: [...(entry.aliases || []), ...(entry.keywords || [])]
            .map(indexKey)
            .filter((item) => item.compact),
        summaryCompact: compactTerm(entry.summary),
    }));
}
export function createMemeStore(file) {
    let lastSyncedAt = '';
    let records = null;
    function load() {
        if (records)
            return records;
        try {
            const raw = JSON.parse(readFileSync(file, 'utf8'));
            if (Array.isArray(raw)) {
                records = buildIndex(normalizeEntries(raw, 'import'));
            }
            else if (raw && typeof raw === 'object' && Array.isArray(raw.entries)) {
                lastSyncedAt = typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : '';
                records = buildIndex(raw.entries.length ? normalizeEntries(raw.entries, 'cloud') : BUILTIN_SAMPLES);
            }
            else {
                records = buildIndex(BUILTIN_SAMPLES);
            }
        }
        catch (error) {
            if (error?.code !== 'ENOENT') {
                records = buildIndex(BUILTIN_SAMPLES);
            }
            else {
                records = buildIndex(BUILTIN_SAMPLES);
            }
        }
        return records;
    }
    function persist(list) {
        const capped = list.slice(0, MAX_ENTRIES);
        const payload = {
            version: 2,
            lastSyncedAt,
            cloudCount: capped.filter((item) => item.source === 'cloud').length,
            entries: capped,
        };
        writeJson(file, payload);
        records = buildIndex(capped);
    }
    function stats() {
        const list = load();
        const bySource = { cloud: 0, manual: 0, import: 0, builtin: 0 };
        for (const item of list)
            bySource[item.entry.source] = (bySource[item.entry.source] || 0) + 1;
        return {
            total: list.length,
            bySource,
            lastSyncedAt,
        };
    }
    function search(input, maximum = 5) {
        const raw = clean(input, 256);
        if (!raw)
            return [];
        const q = indexKey(raw);
        if (!q.compact)
            return [];
        const hits = [];
        for (const rec of load()) {
            let score = scoreKeyMatch(q, rec.titleKey);
            for (const aliasKey of rec.aliasKeys) {
                const alt = Math.round(scoreKeyMatch(q, aliasKey) * 0.92);
                if (alt > score)
                    score = alt;
            }
            if (!score && q.compact.length >= 2 && rec.summaryCompact.includes(q.compact)) {
                score = 420;
            }
            if (score > 0)
                hits.push({ entry: rec.entry, score });
        }
        return hits
            .sort((a, b) => b.score - a.score || a.entry.title.length - b.entry.title.length)
            .slice(0, maximum)
            .map((hit) => ({ ...hit.entry, score: hit.score }));
    }
    function listPage({ page = 1, pageSize = 20, q = '', source = '', } = {}) {
        const safeSize = Math.max(5, Math.min(100, Number(pageSize) || 20));
        const query = clean(q, 128);
        const sourceFilter = clean(source, 24);
        let filtered;
        if (query) {
            filtered = search(query, MAX_ENTRIES).map(({ score: _score, ...entry }) => entry);
            if (sourceFilter && sourceFilter !== 'all') {
                filtered = filtered.filter((item) => item.source === sourceFilter);
            }
        }
        else {
            filtered = load()
                .map((item) => item.entry)
                .filter((item) => !sourceFilter || sourceFilter === 'all' || item.source === sourceFilter);
        }
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / safeSize));
        const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
        const start = (safePage - 1) * safeSize;
        return {
            items: filtered.slice(start, start + safeSize),
            total,
            page: safePage,
            pageSize: safeSize,
            totalPages,
        };
    }
    function upsertManual(input) {
        const title = clean(input.title, 96);
        const summary = clean(input.summary, 1000);
        if (!title || !summary)
            throw Error('词条标题和释义都不能为空。');
        const key = compactTerm(title);
        const entry = {
            title,
            summary,
            aliases: cleanList(input.aliases),
            tags: cleanList(input.tags),
            source: 'manual',
            updatedAt: new Date().toISOString(),
        };
        const current = load().map((item) => item.entry);
        const idx = current.findIndex((item) => compactTerm(item.title) === key);
        if (idx >= 0)
            current[idx] = entry;
        else
            current.unshift(entry);
        persist(current);
        return entry;
    }
    function remove(title) {
        const key = compactTerm(title);
        if (!key)
            return false;
        const current = load().map((item) => item.entry);
        const next = current.filter((item) => compactTerm(item.title) !== key);
        if (next.length === current.length)
            return false;
        persist(next);
        return true;
    }
    function mergeCloud(incoming, { replaceCloud = false } = {}) {
        const current = load().map((item) => item.entry);
        const byKey = new Map();
        for (const item of current) {
            if (replaceCloud && item.source === 'cloud')
                continue;
            if (item.source === 'builtin' && incoming.length > 0)
                continue;
            byKey.set(compactTerm(item.title), item);
        }
        let added = 0;
        let updated = 0;
        for (const item of incoming) {
            const key = compactTerm(item.title);
            if (!key)
                continue;
            const existing = byKey.get(key);
            if (existing?.source === 'manual')
                continue;
            if (existing)
                updated++;
            else
                added++;
            byKey.set(key, { ...item, source: 'cloud' });
        }
        lastSyncedAt = new Date().toISOString();
        const merged = [...byKey.values()];
        merged.sort((a, b) => {
            if (a.source === 'manual' && b.source !== 'manual')
                return -1;
            if (b.source === 'manual' && a.source !== 'manual')
                return 1;
            return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        });
        persist(merged);
        return { total: merged.length, added, updated, lastSyncedAt };
    }
    function replaceFromImport(bytes) {
        if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES)
            throw Error('词库文件须在 32 MiB 以内。');
        const isSqlite = bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'));
        const parsed = isSqlite
            ? readSqliteRows(bytes)
            : JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
        const rows = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.entries)
                ? parsed.entries
                : parsed;
        const next = normalizeEntries(rows, 'import');
        persist(next);
        return next.length;
    }
    return {
        count: () => load().length,
        stats,
        search,
        listPage,
        upsertManual,
        remove,
        mergeCloud,
        replaceFromImport,
    };
}
