import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateBackend } from '../../packages/modules/database/migration.ts'

test('切换保留隐式行号、数字列名、计算列和大整数，目标校验失败时源库仍可写', t => {
  const dir = mkdtempSync(join(tmpdir(),'aura-migration-'))
  const src = new DatabaseSync(':memory:')
  t.after(() => {src.close(); rmSync(dir,{recursive:true,force:true})})
  const path = join(dir,'target.sqlite')
  src.exec('CREATE TABLE sample("2" TEXT,"1" INTEGER,doubled INTEGER GENERATED ALWAYS AS ("1"*2) STORED)')
  src.prepare('INSERT INTO sample(rowid,"2","1") VALUES(?,?,?)').run(74,'first',2n**54n)
  migrateBackend(src,{path})
  const target = new DatabaseSync(path)
  try {
    const row = target.prepare('SELECT rowid,"2" AS label,"1" AS number,doubled FROM sample')
    row.setReadBigInts(true)
    assert.deepEqual({...row.get()},{rowid:74n,label:'first',number:2n**54n,doubled:2n**55n})
  } finally {target.close()}
  assert.throws(() => migrateBackend(src,{path:':memory:',replaceSnapshot:(_,verify)=>verify(()=>{})}), /不一致/)
  src.prepare('INSERT INTO sample("2","1") VALUES(?,?)').run('still writable',1)
  assert.equal(src.prepare('SELECT COUNT(*) AS n FROM sample').get().n,2)
})
