import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { testDatabase } from '../helpers/database.js'
import { cleanupDir } from '../helpers/cleanup.js'
import { messageLogOf, openMessageLog } from '../../src/core/store/messages.ts'

test('旧流水只导入一次。并发追加保持顺序，清除一个人格不影响另一个', async (t) => {
  const db = await testDatabase(t)
  const root = mkdtempSync(join(tmpdir(), 'aurabot-journal-'))
  t.after(() => cleanupDir(root))
  const day = '2026-11-30'
  writeFileSync(join(root, day + '.jsonl'), JSON.stringify({ t: 1, text: '旧消息' }))
  const [a, b] = await Promise.all([messageLogOf(db, 'me', root), messageLogOf(db, 'me', root)])
  assert.equal(a, b)
  const neighbor = await messageLogOf(db, 'me-two', join(root, 'empty'))
  await Promise.all([a.append(day, { t: 2, text: '一' }), b.append(day, { t: 2, text: '二' })])
  await neighbor.append(day, { t: 2, text: '隔壁' })
  assert.deepEqual(
    (await a.read(day)).map((r) => r.text),
    ['旧消息', '一', '二'],
  )
  assert.deepEqual(a.snapshot(day), await a.read(day))
  assert.equal(
    await a.mutate(day, (r) => (r.text === '一' ? { ...r, forgottenAt: 3 } : undefined)),
    1,
  )
  await a.remove(day)
  assert.deepEqual(await (await openMessageLog(db, 'me', root)).read(day), [])
  assert.deepEqual(await neighbor.days(), [day])
  assert.deepEqual(await neighbor.read(day), [{ t: 2, text: '隔壁' }])
})
