import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'
import {
  applyPendingReset,
  applyPendingRollback,
  cancelRollback,
  listHistorySnapshots,
  rollbackPending,
  scheduleReset,
  scheduleRollback,
} from '../../packages/app/backup/reset.ts'

test('历史回滚：先归档当前数据再从历史快照恢复，且原始快照完整保留可重复回滚', t => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-rollback-test-'))
  const v2 = join(root, 'v2')
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(() => {
    if (prev === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = prev
    cleanupDir(root)
  })

  mkdirSync(join(v2, 'config'), { recursive: true })
  writeFileSync(join(v2, 'config', 'settings.json'), JSON.stringify({ marker: 'v1-snapshot' }), 'utf8')
  writeFileSync(join(v2, 'config.json'), JSON.stringify({ marker: 'v1-root' }), 'utf8')

  scheduleReset(true)
  const archived = applyPendingReset()
  assert.ok(archived && existsSync(archived), '重置时应产生历史备份快照')

  mkdirSync(join(v2, 'config'), { recursive: true })
  writeFileSync(join(v2, 'config', 'settings.json'), JSON.stringify({ marker: 'v2-current' }), 'utf8')
  writeFileSync(join(v2, 'config.json'), JSON.stringify({ marker: 'v2-root' }), 'utf8')

  const list = listHistorySnapshots()
  assert.equal(list.length, 1)
  const snap = list[0]
  assert.ok(snap.files >= 1)

  scheduleRollback(snap.id)
  assert.equal(rollbackPending(), true)
  cancelRollback()
  assert.equal(rollbackPending(), false)

  scheduleRollback(snap.id)
  const result = applyPendingRollback()
  assert.ok(result, '重启应用回滚应成功执行')
  assert.equal(result.snapshotId, snap.id)
  assert.ok(existsSync(result.archivedCurrent), '回滚前应先将当前数据自动备份为新快照')

  const restored = JSON.parse(readFileSync(join(v2, 'config', 'settings.json'), 'utf8'))
  assert.equal(restored.marker, 'v1-snapshot', '应已完整恢复为目标快照内容')

  const afterList = listHistorySnapshots()
  assert.equal(afterList.length, 2, '原快照应完整保留，同时新增回滚前快照')
  assert.ok(afterList.some(item => item.id === snap.id), '原快照不可被消费删除')
  assert.equal(rollbackPending(), false)
})
