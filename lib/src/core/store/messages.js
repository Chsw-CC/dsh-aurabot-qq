import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importLegacyTables } from "./migrations/sqlite.js";
export async function openMessageLog(db, scope, legacyDir) {
    db.extend('chat_journal', { id: 'unsigned', scope: 'string', day: 'string', at: 'double', payload: 'json' }, { primary: 'id', autoInc: true, indexes: [['scope', 'day', 'at']] });
    db.extend('chat_journal_day_import', { scope: 'string', day: 'string' }, { primary: ['scope', 'day'] });
    await db.prepared();
    await importLegacyTables(db, join(legacyDir, 'messages.db'), 'chat-journal:' + scope, {
        messages: (row, tx) => tx.create('chat_journal', {
            scope,
            day: row.day,
            at: row.t,
            payload: JSON.parse(row.payload),
        }),
        imported_days: (row, tx) => tx.create('chat_journal_day_import', { scope, day: row.day }),
    }, { messages: 'id' });
    const legacyDays = existsSync(legacyDir)
        ? readdirSync(legacyDir).filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
        : [];
    for (const name of legacyDays) {
        const day = name.slice(0, 10);
        const key = { scope, day };
        await db.withTransaction(async (tx) => {
            if ((await tx.get('chat_journal_day_import', key)).length)
                return;
            if (!(await tx.get('chat_journal', key, { limit: 1, fields: ['id'] })).length) {
                for (const [index, line] of readFileSync(join(legacyDir, name), 'utf8')
                    .split('\n')
                    .entries()) {
                    if (!line.trim())
                        continue;
                    let payload;
                    try {
                        payload = JSON.parse(line);
                        if (!payload || typeof payload !== 'object' || Array.isArray(payload))
                            throw Error('Expected a message');
                    }
                    catch (cause) {
                        throw Error(`聊天记录 ${day} 第 ${index + 1} 行损坏，已保留源文件`, { cause });
                    }
                    await tx.create('chat_journal', { ...key, at: Number(payload.t) || 0, payload });
                }
            }
            await tx.create('chat_journal_day_import', key);
        });
    }
    const days = new Map();
    function publish(row) {
        let rows = days.get(row.day);
        if (!rows)
            days.set(row.day, (rows = new Map()));
        rows.set(row.id, { at: row.at, payload: row.payload });
    }
    for (const row of await db.get('chat_journal', { scope }))
        publish(row);
    let tail = Promise.resolve();
    const transact = (work) => {
        const result = tail.then(work);
        tail = result.catch(() => { });
        return result;
    };
    return {
        snapshotDays(match) {
            return [...days.keys()]
                .filter((day) => {
                if (!match)
                    return true;
                for (const row of days.get(day).values())
                    if (match(row.payload))
                        return true;
                return false;
            })
                .sort();
        },
        snapshot(day) {
            return [...(days.get(day) ?? [])]
                .sort(([a, x], [b, y]) => x.at - y.at || a - b)
                .map(([, row]) => structuredClone(row.payload));
        },
        append: (day, payload) => transact(async () => {
            publish(await db.create('chat_journal', { scope, day, at: Number(payload.t) || 0, payload }));
        }),
        importDay(day, rows) {
            return transact(async () => {
                const key = (p) => JSON.stringify([p.chatId, p.t, p.mid, p.uid, p.who, p.text]);
                const seen = new Map();
                for (const { payload } of days.get(day)?.values() ?? []) {
                    const id = key(payload);
                    seen.set(id, (seen.get(id) || 0) + 1);
                }
                const added = [];
                await db.withTransaction(async (tx) => {
                    for (const payload of rows) {
                        const id = key(payload);
                        const count = seen.get(id) || 0;
                        if (count) {
                            seen.set(id, count - 1);
                            continue;
                        }
                        added.push(await tx.create('chat_journal', { scope, day, at: payload.t, payload }));
                    }
                });
                added.forEach(publish);
                return added.length;
            });
        },
        async read(day) {
            await tail;
            const rows = await db.get('chat_journal', { scope, day }, { sort: { at: 'asc', id: 'asc' }, fields: ['payload'] });
            return rows.map((row) => row.payload);
        },
        async days() {
            const rows = await db
                .select('chat_journal', { scope })
                .groupBy('day')
                .orderBy('day')
                .execute();
            return rows.map((row) => row.day);
        },
        async mutate(day, fn) {
            return transact(async () => {
                const changes = [];
                await db.withTransaction(async (tx) => {
                    for (const row of await tx.get('chat_journal', { scope, day })) {
                        const next = fn(row.payload);
                        if (!next || next === row.payload)
                            continue;
                        const patch = { at: Number(next.t) || 0, payload: next };
                        await tx.set('chat_journal', { scope, id: row.id }, patch);
                        changes.push({ ...row, ...patch });
                    }
                });
                changes.forEach(publish);
                return changes.length;
            });
        },
        clear() {
            return transact(async () => {
                await db.remove('chat_journal', { scope });
                days.clear();
            });
        },
        remove(day, match) {
            return transact(async () => {
                const ids = [];
                await db.withTransaction(async (tx) => {
                    await tx.upsert('chat_journal_day_import', [{ scope, day }]);
                    if (!match) {
                        await tx.remove('chat_journal', { scope, day });
                        return;
                    }
                    for (const row of await tx.get('chat_journal', { scope, day })) {
                        if (match(row.payload))
                            ids.push(row.id);
                    }
                    for (let i = 0; i < ids.length; i += 500)
                        await tx.remove('chat_journal', { scope, day, id: ids.slice(i, i + 500) });
                });
                for (const id of ids)
                    days.get(day)?.delete(id);
                if (!match || !days.get(day)?.size)
                    days.delete(day);
            });
        },
    };
}
const ledgers = new WeakMap();
export function messageLogOf(db, scope, directory) {
    let scopes = ledgers.get(db);
    if (!scopes)
        ledgers.set(db, (scopes = new Map()));
    let pending = scopes.get(scope);
    if (!pending) {
        pending = openMessageLog(db, scope, directory)
            .then((store) => {
            let views = snapshots.get(db);
            if (!views)
                snapshots.set(db, (views = new Map()));
            views.set(scope, store);
            return store;
        })
            .catch((error) => {
            scopes.delete(scope);
            throw error;
        });
        scopes.set(scope, pending);
    }
    return pending;
}
const snapshots = new WeakMap();
export function accountJournal(db) {
    const views = db && snapshots.get(db);
    const primary = views?.get('');
    if (!primary || views.size === 1)
        return primary;
    const stores = [...views.values()];
    const sorted = (rows) => rows.flat().sort((a, b) => a.t - b.t);
    const days = (sets) => [...new Set(sets.flat())].sort();
    return {
        ...primary,
        snapshotDays: (match) => days(stores.map((s) => s.snapshotDays(match))),
        snapshot: (day) => sorted(stores.map((s) => s.snapshot(day))),
        days: async () => days(await Promise.all(stores.map((s) => s.days()))),
        read: async (day) => sorted(await Promise.all(stores.map((s) => s.read(day)))),
        async mutate(day, fn) {
            let count = 0;
            for (const store of stores)
                count += await store.mutate(day, fn);
            return count;
        },
        async remove(day, match) {
            for (const store of stores)
                await store.remove(day, match);
        },
    };
}
export function journalSnapshot(db, scope) {
    return db && snapshots.get(db)?.get(scope);
}
