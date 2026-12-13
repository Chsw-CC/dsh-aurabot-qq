import { existsSync } from 'node:fs';
export async function importLegacyTables(db, file, id, tables, orderBy = {}) {
    if (!existsSync(file))
        return;
    db.extend('aurabot_import', { id: 'string' }, { primary: 'id' });
    await db.prepared();
    if ((await db.get('aurabot_import', { id })).length)
        return;
    const { DatabaseSync } = await import('node:sqlite');
    const source = new DatabaseSync(file, { readOnly: true });
    try {
        source.exec('BEGIN');
        const version = Number(source.prepare('PRAGMA user_version').get()?.user_version ?? 0);
        await db.withTransaction(async (tx) => {
            if ((await tx.get('aurabot_import', { id })).length)
                return;
            for (const [name, write] of Object.entries(tables)) {
                if (!source.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name))
                    continue;
                const quoted = '"' + name.replaceAll('"', '""') + '"';
                const order = orderBy[name] ? ' ORDER BY "' + orderBy[name].replaceAll('"', '""') + '"' : '';
                for (const row of source.prepare('SELECT * FROM ' + quoted + order).iterate())
                    await write(row, tx, version);
            }
            await tx.create('aurabot_import', { id });
        });
    }
    finally {
        source.close();
    }
}
