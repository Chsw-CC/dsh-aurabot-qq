import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { openDatabase } from '../../packages/modules/database/transfer.ts'
import { cleanupDir } from './cleanup.js'

export async function testDatabase(t) {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-test-db-'))
  const identity = join(root, 'identity.sqlite')
  const directory = createIdentityDirectory(() => identity, () => ({ owners: [] }))
  directory.initialize()
  const runtime = await openDatabase({ path: join(root, 'data.sqlite') }, identity, directory)
  t.after(async () => {
    await runtime.close()
    directory.close()
    cleanupDir(root)
  })
  return runtime.service
}
