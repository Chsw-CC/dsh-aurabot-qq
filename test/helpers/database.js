import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { openDatabase } from '../../packages/modules/database/transfer.ts'
import { cleanupDir } from './cleanup.js'

export async function testDatabase(t, driver = 'sqlite', file) {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-test-db-'))
  const identity = join(root, 'identity.sqlite')
  const directory = createIdentityDirectory(
    () => identity,
    () => ({ owners: [] }),
  )
  const catalog = new Map()
  const records = {
    kind: 'records',
    initialized: () => catalog.size > 0,
    load: () => structuredClone([...catalog.values()]),
    commit(put, drop) {
      for (const table of drop) catalog.delete(table)
      for (const table of put) catalog.set(table.name, structuredClone(table))
    },
    replace(tables) {
      catalog.clear()
      this.commit(tables, [])
    },
  }
  const runtime = await openDatabase(
    driver === 'records' ? records : { path: file ?? join(root, 'data.sqlite') },
    identity,
    directory,
  )
  t.after(async () => {
    await runtime.close()
    directory.close()
    cleanupDir(root)
  })
  return runtime.service
}
