import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const identifier = (name) => '"' + name.replaceAll('"', '""') + '"';
export function* snapshot(db) {
    const objects = db
        .prepare("SELECT type,name,sql FROM main.sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name")
        .all();
    for (const object of objects) {
        yield [String(object.sql), []];
        if (object.type !== 'table')
            continue;
        const table = identifier(String(object.name));
        const fields = db
            .prepare('SELECT name,hidden FROM pragma_table_xinfo(?,?) ORDER BY cid')
            .all(object.name, 'main');
        const columns = fields.filter((field) => field.hidden === 0).map((field) => String(field.name));
        const names = new Set(fields.map((field) => String(field.name).toLowerCase()));
        const rowid = ['rowid', '_rowid_', 'oid'].find((key) => !names.has(key));
        const meta = db
            .prepare('SELECT wr FROM pragma_table_list WHERE schema=? AND name=?')
            .get('main', object.name);
        if (rowid && meta?.wr === 0)
            columns.unshift(rowid);
        const fieldsSql = columns.map(identifier).join(',');
        const insert = 'INSERT INTO ' +
            table +
            ' (' +
            fieldsSql +
            ') VALUES (' +
            columns.map(() => '?').join(',') +
            ')';
        const stmt = db.prepare('SELECT ' +
            columns.map((key, i) => identifier(key) + ' AS c' + i).join(',') +
            ' FROM main.' +
            table);
        stmt.setReadBigInts(true);
        for (const row of stmt.iterate())
            yield [insert, columns.map((_, i) => row['c' + i])];
    }
    if (db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name='sqlite_sequence'").get()) {
        const query = db.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name');
        query.setReadBigInts(true);
        const rows = query.all();
        if (rows.length ||
            objects.some((obj) => obj.type === 'table' && /\bAUTOINCREMENT\b/i.test(String(obj.sql))))
            yield ['DELETE FROM sqlite_sequence', []];
        for (const row of rows) {
            yield ['INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)', [row.name, row.seq]];
        }
    }
}
function digest(db) {
    const hash = createHash('sha256');
    for (const record of snapshot(db))
        hash.update(JSON.stringify(record, (_, v) => (typeof v === 'bigint' ? { integer: String(v) } : v)) + '\n');
    return hash.digest('hex');
}
export function migrateBackend(source, target) {
    if (source.isTransaction)
        throw Error('有数据库事务正在执行，请稍后重试。');
    source.exec('BEGIN IMMEDIATE');
    try {
        const expected = digest(source);
        const verify = (db) => {
            if (digest(db) !== expected)
                throw Error('目标库的结构或数据与原库不一致，已取消切换。');
        };
        if (target.path === ':memory:') {
            if (!target.replaceSnapshot)
                throw Error('请先更新目标数据库插件以支持迁移。');
            target.replaceSnapshot(snapshot(source), (restore) => {
                const check = new DatabaseSync(':memory:');
                try {
                    restore((sql, args) => check.prepare(sql).run(...args));
                    verify(check);
                }
                finally {
                    check.close();
                }
            });
        }
        else {
            const dest = new DatabaseSync(target.path);
            try {
                dest.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
                for (const row of dest
                    .prepare("SELECT type,name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY CASE type WHEN 'table' THEN 1 ELSE 0 END")
                    .all()) {
                    if (['table', 'view', 'trigger', 'index'].includes(String(row.type)))
                        dest.exec('DROP ' + row.type + ' IF EXISTS ' + identifier(String(row.name)));
                }
                for (const [sql, args] of snapshot(source))
                    dest.prepare(sql).run(...args);
                verify(dest);
                dest.exec('COMMIT');
            }
            finally {
                dest.close();
            }
        }
    }
    finally {
        source.exec('ROLLBACK');
    }
}
