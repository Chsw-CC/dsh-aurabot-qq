import { existsSync } from 'node:fs'
import type { Database } from 'minato'

declare module 'minato' {
  interface Tables {
    aurabot_import: { id: string }
  }
}

type ImportTable = (row: Record<string, any>, tx: Database) => Promise<unknown>

/** Read an old SQLite file once, with one consistent source snapshot and one destination transaction. */
export async function importLegacyTables(db: Database, file: string, id: string, tables: Record<string, ImportTable>) {
  if (!existsSync(file)) return
  db.extend('aurabot_import', { id: 'string' }, { primary: 'id' })
  await db.prepared()
  if ((await db.get('aurabot_import', { id })).length) return
  const { DatabaseSync } = await import('node:sqlite')
  const source = new DatabaseSync(file, { readOnly: true })
  try {
    source.exec('BEGIN')
    await db.withTransaction(async tx => {
      if ((await tx.get('aurabot_import', { id })).length) return
      for (const [name, write] of Object.entries(tables)) {
        if (!source.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name)) continue
        const quoted = '"' + name.replaceAll('"', '""') + '"'
        for (const row of source.prepare('SELECT * FROM ' + quoted).iterate()) await write(row, tx)
      }
      await tx.create('aurabot_import', { id })
    })
  } finally {
    source.close()
  }
}
