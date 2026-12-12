import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testDatabase } from '../helpers/database.js'
import { openQuoteIndex } from '../../src/core/store/quote-index.ts'
import { importLegacyTables } from '../../src/core/store/migrations/sqlite.ts'
import { migrateBackend } from '../../packages/modules/database/migration.ts'

test('切换保留隐式行号、数字列名、计算列和大整数，目标校验失败时源库仍可写', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aura-migration-'))
  const src = new DatabaseSync(':memory:')
  t.after(() => {
    src.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const path = join(dir, 'target.sqlite')
  src.exec(
    'CREATE TABLE sample("2" TEXT,"1" INTEGER,doubled INTEGER GENERATED ALWAYS AS ("1"*2) STORED)',
  )
  src.prepare('INSERT INTO sample(rowid,"2","1") VALUES(?,?,?)').run(74, 'first', 2n ** 54n)
  migrateBackend(src, { path })
  const target = new DatabaseSync(path)
  try {
    const row = target.prepare('SELECT rowid,"2" AS label,"1" AS number,doubled FROM sample')
    row.setReadBigInts(true)
    assert.deepEqual(
      { ...row.get() },
      { rowid: 74n, label: 'first', number: 2n ** 54n, doubled: 2n ** 55n },
    )
  } finally {
    target.close()
  }
  assert.throws(
    () =>
      migrateBackend(src, { path: ':memory:', replaceSnapshot: (_, verify) => verify(() => {}) }),
    /不一致/,
  )
  src.prepare('INSERT INTO sample("2","1") VALUES(?,?)').run('still writable', 1)
  assert.equal(src.prepare('SELECT COUNT(*) AS n FROM sample').get().n, 2)
})

test('旧引用库迁移失败时回滚，重试保留撤回标记，重开不会复活已删记录', async (t) => {
  const db = await testDatabase(t)
  const root = mkdtempSync(join(tmpdir(), 'aura-legacy-quotes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'quotes.db')
  const legacy = new DatabaseSync(file)
  try {
    legacy.exec(
      'CREATE TABLE messages(room TEXT,id TEXT,author TEXT,content TEXT,created INTEGER,deleted INTEGER)',
    )
    const insert = legacy.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?)')
    insert.run('group', 'one', 'a', '正文', 13, null)
    insert.run('group', 'two', 'a', '旧正文', 14, 18)
  } finally {
    legacy.close()
  }

  db.extend('quote_migration_probe', { id: 'string' }, { primary: 'id' })
  await assert.rejects(
    importLegacyTables(db, file, 'probe', {
      messages: async (row, tx) => {
        await tx.create('quote_migration_probe', { id: row.id })
        if (row.id === 'two') throw Error('fixture failure')
      },
    }),
    /fixture failure/,
  )
  assert.deepEqual(await db.get('quote_migration_probe', {}), [])
  assert.deepEqual(await db.get('aurabot_import', { id: 'probe' }), [])
  const store = await openQuoteIndex(db, file)
  assert.equal((await store.get('group', 'group', 'one')).content, '正文')
  assert.equal((await store.get('group', 'group', 'two')).deletedAt, 18)
  await db.remove('quote_message', { room: 'group', id: 'one' })
  const reopened = await openQuoteIndex(db, file)
  assert.equal(await reopened.get('group', 'group', 'one'), undefined)
})
