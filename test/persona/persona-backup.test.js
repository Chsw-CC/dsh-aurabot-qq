import { tempV2Dir } from '../helpers/v2-data.js'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPersonaMemories } from '../../packages/modules/memory/engine/store/store.ts'
import { testDatabase } from '../helpers/database.js'
import {
  createBackup,
  stageRestore,
  applyPendingRestore,
} from '../../packages/app/backup/backup.ts'
import { cleanupDir } from '../helpers/cleanup.js'

let Database
try {
  ;({ DatabaseSync: Database } = await import('node:sqlite'))
} catch {}
const log = { info() {}, warn() {}, debug() {} }

test(
  'persona-data 里的记忆库使用数据库逻辑快照备份，恢复后内容完整',
  { skip: !Database },
  async (t) => {
    const root = tempV2Dir(join(tmpdir(), 'aurabot-persona-backup-'))
    const previous = process.env.AURABOT_DATA_DIR
    process.env.AURABOT_DATA_DIR = root
    t.after(() => {
      if (previous === undefined) delete process.env.AURABOT_DATA_DIR
      else process.env.AURABOT_DATA_DIR = previous
      cleanupDir(root)
    })
    writeFileSync(join(root, 'config.json'), '{}')
    const dir = join(root, 'persona-data', 'xiaoxing')
    mkdirSync(dir, { recursive: true })
    const expected = { items: [{ id: 's1', text: '小星记得主人喜欢草莓', at: 1 }] }
    const db = await testDatabase(t)
    const roots = [{ scope: 'xiaoxing', dir }]
    const repo = await openPersonaMemories(db, roots)
    const store = repo.open('xiaoxing')
    await store.run(() => store.save(expected))
    const backup = await createBackup({ database: db })
    await store.run(() => store.save({ items: [] }))
    await stageRestore(backup.file)
    applyPendingRestore(995)
    const reopened = await openPersonaMemories(db, roots)
    assert.deepEqual(reopened.open('xiaoxing').load(), expected)
    assert.equal(existsSync(join(dir, 'memory-restore.json')), false)
  },
)
