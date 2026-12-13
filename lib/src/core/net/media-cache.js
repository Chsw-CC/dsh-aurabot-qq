import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from "../store/index.js";
export const MEDIA_CACHE_MAX_BYTES = 200 * 1024 * 1024;
export const MEDIA_CACHE_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MEDIA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
function emptyIndex() {
    return { version: 1, records: {}, keyToHash: {} };
}
function isLocalPath(value) {
    return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('file://');
}
function isInlineData(value) {
    return value.startsWith('base64://') || /^data:/i.test(value);
}
export function extractQqFileIdFromUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (!/(?:^|\.)(?:qpic\.cn|nt\.qq\.com\.cn|qq\.com)$/i.test(parsed.hostname))
            return '';
        const fileid = parsed.searchParams.get('fileid') || parsed.searchParams.get('file_id') || '';
        return fileid.trim();
    }
    catch {
        return '';
    }
}
export function mediaCacheKeys(el) {
    const attrs = el?.attrs;
    if (!attrs)
        return [];
    const keys = new Set();
    const rawFileId = String(attrs.fileId ?? attrs.file_id ?? '').trim();
    if (rawFileId && !isInlineData(rawFileId) && !isLocalPath(rawFileId)) {
        keys.add(`fid:${rawFileId}`);
    }
    const rawFile = String(attrs.file ?? '').trim();
    if (rawFile &&
        !isInlineData(rawFile) &&
        !isLocalPath(rawFile) &&
        !/^https?:\/\//i.test(rawFile)) {
        keys.add(`file:${rawFile}`);
    }
    const rawUrl = String(attrs.url ?? '').trim();
    if (/^https?:\/\//i.test(rawUrl)) {
        keys.add(`url:${rawUrl}`);
        const qqFileId = extractQqFileIdFromUrl(rawUrl);
        if (qqFileId)
            keys.add(`fid:${qqFileId}`);
    }
    return [...keys];
}
export function createMediaCache(opts) {
    const resolveDir = typeof opts?.dir === 'function'
        ? opts.dir
        : opts?.dir
            ? () => opts.dir
            : () => dataDir('media-cache');
    const maxBytes = Math.max(1024, Number(opts?.maxBytes ?? MEDIA_CACHE_MAX_BYTES));
    const maxFileBytes = Math.max(1024, Number(opts?.maxFileBytes ?? MEDIA_CACHE_MAX_FILE_BYTES));
    const ttlMs = Math.max(1000, Number(opts?.ttlMs ?? MEDIA_CACHE_TTL_MS));
    let loadedDir = '';
    let index = emptyIndex();
    const indexFile = (dir) => join(dir, 'index.json');
    const blobFile = (dir, hash) => join(dir, `${hash}.bin`);
    function ensureLoaded() {
        const dir = resolveDir();
        if (loadedDir === dir)
            return dir;
        loadedDir = dir;
        index = emptyIndex();
        try {
            const file = indexFile(dir);
            if (existsSync(file)) {
                const parsed = JSON.parse(readFileSync(file, 'utf8'));
                if (parsed && typeof parsed === 'object' && parsed.records && parsed.keyToHash) {
                    index = {
                        version: 1,
                        records: parsed.records,
                        keyToHash: parsed.keyToHash,
                    };
                }
            }
        }
        catch {
            index = emptyIndex();
        }
        return dir;
    }
    function persist(dir) {
        try {
            mkdirSync(dir, { recursive: true });
            const file = indexFile(dir);
            const tmp = `${file}.tmp`;
            writeFileSync(tmp, JSON.stringify(index), 'utf8');
            renameSync(tmp, file);
        }
        catch { }
    }
    function removeRecord(dir, hash) {
        const rec = index.records[hash];
        if (rec) {
            for (const key of rec.keys) {
                if (index.keyToHash[key] === hash)
                    delete index.keyToHash[key];
            }
            delete index.records[hash];
        }
        try {
            const file = blobFile(dir, hash);
            if (existsSync(file))
                unlinkSync(file);
        }
        catch { }
    }
    function pruneInternal(dir, now) {
        let dirty = false;
        for (const [hash, rec] of Object.entries(index.records)) {
            if (!rec || now - rec.createdAt > ttlMs || !existsSync(blobFile(dir, hash))) {
                removeRecord(dir, hash);
                dirty = true;
            }
        }
        for (const [key, hash] of Object.entries(index.keyToHash)) {
            if (!index.records[hash]) {
                delete index.keyToHash[key];
                dirty = true;
            }
        }
        return dirty;
    }
    function evictIfNeeded(dir) {
        const list = Object.values(index.records);
        let total = list.reduce((sum, rec) => sum + (Number(rec.size) || 0), 0);
        if (total <= maxBytes)
            return false;
        list.sort((a, b) => a.lastAccessAt - b.lastAccessAt || a.createdAt - b.createdAt);
        let dirty = false;
        for (const rec of list) {
            if (total <= maxBytes)
                break;
            removeRecord(dir, rec.hash);
            total -= Number(rec.size) || 0;
            dirty = true;
        }
        return dirty;
    }
    function get(keys, now = Date.now()) {
        if (!keys.length)
            return undefined;
        const dir = ensureLoaded();
        let dirty = false;
        for (const key of keys) {
            const hash = index.keyToHash[key];
            if (!hash)
                continue;
            const rec = index.records[hash];
            if (!rec) {
                delete index.keyToHash[key];
                dirty = true;
                continue;
            }
            if (now - rec.createdAt > ttlMs) {
                removeRecord(dir, hash);
                dirty = true;
                continue;
            }
            const file = blobFile(dir, hash);
            if (!existsSync(file)) {
                removeRecord(dir, hash);
                dirty = true;
                continue;
            }
            try {
                const data = readFileSync(file);
                rec.lastAccessAt = now;
                for (const extra of keys) {
                    if (!rec.keys.includes(extra))
                        rec.keys.push(extra);
                    index.keyToHash[extra] = hash;
                }
                persist(dir);
                return data;
            }
            catch {
                removeRecord(dir, hash);
                dirty = true;
            }
        }
        if (dirty)
            persist(dir);
        return undefined;
    }
    function put(keys, data, now = Date.now()) {
        const cleanKeys = [...new Set(keys.filter((k) => typeof k === 'string' && k))];
        if (!cleanKeys.length || !Buffer.isBuffer(data) || !data.length || data.length > maxFileBytes) {
            return false;
        }
        const dir = ensureLoaded();
        pruneInternal(dir, now);
        const hash = createHash('sha256').update(data).digest('hex');
        try {
            mkdirSync(dir, { recursive: true });
            const file = blobFile(dir, hash);
            if (!existsSync(file)) {
                const tmp = `${file}.tmp`;
                writeFileSync(tmp, data);
                renameSync(tmp, file);
            }
        }
        catch {
            return false;
        }
        const existing = index.records[hash];
        const mergedKeys = new Set(existing?.keys || []);
        for (const key of cleanKeys) {
            const prevHash = index.keyToHash[key];
            if (prevHash && prevHash !== hash && index.records[prevHash]) {
                const prev = index.records[prevHash];
                prev.keys = prev.keys.filter((item) => item !== key);
                if (!prev.keys.length)
                    removeRecord(dir, prevHash);
            }
            mergedKeys.add(key);
            index.keyToHash[key] = hash;
        }
        index.records[hash] = {
            hash,
            size: data.length,
            createdAt: existing ? existing.createdAt : now,
            lastAccessAt: now,
            keys: [...mergedKeys],
        };
        evictIfNeeded(dir);
        persist(dir);
        return true;
    }
    function del(keys) {
        if (!keys.length)
            return;
        const dir = ensureLoaded();
        let dirty = false;
        for (const key of keys) {
            const hash = index.keyToHash[key];
            if (!hash)
                continue;
            delete index.keyToHash[key];
            const rec = index.records[hash];
            if (rec) {
                rec.keys = rec.keys.filter((item) => item !== key);
                if (!rec.keys.length)
                    removeRecord(dir, hash);
            }
            dirty = true;
        }
        if (dirty)
            persist(dir);
    }
    function prune(now = Date.now()) {
        const dir = ensureLoaded();
        const d1 = pruneInternal(dir, now);
        const d2 = evictIfNeeded(dir);
        if (d1 || d2)
            persist(dir);
    }
    function clear() {
        const dir = ensureLoaded();
        for (const hash of Object.keys(index.records)) {
            removeRecord(dir, hash);
        }
        index = emptyIndex();
        persist(dir);
    }
    function stats(now = Date.now()) {
        const dir = ensureLoaded();
        if (pruneInternal(dir, now))
            persist(dir);
        const list = Object.values(index.records);
        return {
            count: list.length,
            totalBytes: list.reduce((sum, rec) => sum + (Number(rec.size) || 0), 0),
            maxBytes,
            maxFileBytes,
            ttlMs,
        };
    }
    return { get, put, delete: del, prune, clear, stats };
}
export const defaultMediaCache = createMediaCache();
