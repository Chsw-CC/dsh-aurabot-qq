import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmdirSync, rmSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { storageRoot } from '../../../src/core/store/layout.ts'
import { tempRoot, cacheDirectory } from '../../../src/core/store/temp.ts'
import {
  RESET_MARKER as marker,
  ROLLBACK_MARKER as rollbackMarker,
  RUNTIME_FILES as runtimeFiles,
  archiveEntry,
  copyDirectory,
  createFullSnapshot,
  formatSnapshotStamp,
  hasConfigProof,
  listHistorySnapshots,
  resolveSnapshotDir,
  snapshotRoot as resetRoot,
  snapshotsParentDir,
  type FullSnapshotOptions,
  type HistorySnapshot,
  type SnapshotKind,
} from './snapshot.ts'

export {
  createFullSnapshot,
  listHistorySnapshots,
  snapshotsParentDir,
  type FullSnapshotOptions,
  type HistorySnapshot,
  type SnapshotKind,
}
export const resetPending = () => existsSync(join(storageRoot(),marker))
export const rollbackPending = () => existsSync(join(storageRoot(), rollbackMarker))

export function scheduleReset(backup = true) {
  const root = resetRoot()
  if (resetPending()) return
  if (!lstatSync(join(root, existsSync(join(root,'config','global.json')) ? 'config/global.json' : 'config.json')).isFile()) throw Error('无法确认当前 AuraBot 数据目录')
  writeFileSync(join(root, marker), JSON.stringify({ root, id: randomUUID(), backup }), { flag: 'wx', mode: 0o600 })
}

export function cancelReset() {
  if (!resetPending()) return
  const root = resetRoot()
  const archive = requestedArchive(root)
  if (JSON.parse(readFileSync(join(root, marker), 'utf8')).purging) throw Error('数据清理已经开始，请重试以完成重置')
  if (existsSync(archive)) throw Error('数据归档尚未完成，请重试重置')
  unlinkSync(join(root, marker))
}

function requestedArchive(root: string) {
  const file = join(root, marker)
  const request = JSON.parse(readFileSync(file, 'utf8'))
  if (request.root !== root) throw Error('重置请求与数据目录不符')
  // Already queued requests may predate the archive identifier.
  if (request.id === undefined) {
    request.id = randomUUID()
    const temp = join(root, marker + '.' + request.id)
    writeFileSync(temp, JSON.stringify(request), { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  }
  if (typeof request.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id)) throw Error('重置请求编号无效')
  return join(dirname(root), basename(root) + '-before-reset-' + request.id)
}

export function applyPendingReset() {
  if (!resetPending()) return
  const root = resetRoot()
  const archive = requestedArchive(root)
  const resuming = existsSync(archive)
  if (resuming && (process.platform !== 'win32' || !lstatSync(archive).isDirectory() || relative(archive, realpathSync(archive)) !== '')) throw Error('重置归档目录无效')
  const relativeConfig = [root,archive].some(dir=>existsSync(join(dir,'config','global.json'))) ? 'config/global.json' : 'config.json'
  const config = join(root, relativeConfig)
  const request = JSON.parse(readFileSync(join(root, marker), 'utf8'))
  const proof = resuming && !existsSync(config) ? join(archive, relativeConfig) : config
  if (!(request.backup === false && request.purging === true && !existsSync(config)) && !lstatSync(proof).isFile()) {
    throw Error('无法确认当前 AuraBot 数据目录')
  }
  if (request.backup === false) {
    if (resuming) throw Error('上一次归档未完成，无法切换重置方式')
    if (!request.purging) {
      const next = join(root, marker + '.tmp-' + request.id)
      writeFileSync(next, JSON.stringify({ ...request, purging: true }), { mode: 0o600 })
      renameSync(next, join(root, marker))
    }
    if (existsSync(tempRoot())) rmSync(cacheDirectory(), { recursive: true, force: true, maxRetries: 4 })
    for (const entry of readdirSync(root)) {
      if ([marker, relativeConfig.split('/')[0], 'dev-build.pid', 'dsh-dev.err.log', 'dsh-dev.out.log'].includes(entry)) continue
      rmSync(join(root, entry), { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
    }
    // Keep the config as proof of ownership until the last potentially locked entry is gone.
    rmSync(join(root, relativeConfig.split('/')[0]), { recursive: relativeConfig.includes('/'), force: true })
    unlinkSync(join(root, marker))
    return
  }
  let keepRoot = resuming
  if (!resuming) {
    try { renameSync(root, archive) }
    catch (error) {
      if (process.platform !== 'win32' || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      keepRoot = true
    }
  }
  if (keepRoot) {
    // Windows permits the host to keep its working directory and launcher logs open during plugin reload.
    const runtime = new Set(['dev-build.pid', 'dsh-dev.err.log', 'dsh-dev.out.log'])
    if (!resuming) mkdirSync(archive, { mode: 0o700 })
    const rollback: Array<() => void> = []
    try {
      for (const name of readdirSync(root)) {
        if (name !== marker && !runtime.has(name)) archiveEntry(join(root, name), join(archive, name), rollback)
      }
      for (const name of runtime) {
        const target = join(archive, name)
        if (existsSync(join(root, name)) && !existsSync(target)) {
          copyFileSync(join(root, name), target)
          rollback.push(() => unlinkSync(target))
        }
      }
      unlinkSync(join(root, marker))
    } catch (error) {
      for (const undo of rollback.reverse()) undo()
      if (!resuming) rmdirSync(archive)
      throw error
    }
    return archive
  }
  try {
    mkdirSync(root, { mode: 0o700 })
  } catch (error) {
    if (!existsSync(root)) renameSync(archive, root)
    throw error
  }
  unlinkSync(join(archive, marker))
  return archive
}

export function scheduleRollback(snapshotId: string) {
  const root = resetRoot()
  if (resetPending()) throw Error('当前有待执行的重置任务，请先处理')
  if (rollbackPending()) return
  resolveSnapshotDir(root, snapshotId)
  writeFileSync(
    join(root, rollbackMarker),
    JSON.stringify({ root, snapshotId, archiveId: randomUUID(), createdAt: Date.now() }),
    { flag: 'wx', mode: 0o600 },
  )
}

export function cancelRollback() {
  if (!rollbackPending()) return
  const root = resetRoot()
  unlinkSync(join(root, rollbackMarker))
}

/**
 * 执行预约的历史回滚：
 * 1. 先把当前正在使用的数据自动归档为一条新的 `-before-rollback-` 历史快照；
 * 2. 将选中的历史快照**复制**到当前数据目录（原历史快照永不删除、永不改动）。
 */
export function applyPendingRollback(): { snapshotId: string; archivedCurrent: string } | undefined {
  if (!rollbackPending()) return
  const root = resetRoot()
  const markerPath = join(root, rollbackMarker)
  const request = JSON.parse(readFileSync(markerPath, 'utf8'))
  if (request.root !== root) throw Error('回滚请求与数据目录不符')
  const sourceDir = resolveSnapshotDir(root, String(request.snapshotId || ''))
  const archiveId = typeof request.archiveId === 'string' && request.archiveId ? request.archiveId : randomUUID()
  const stamp = formatSnapshotStamp(new Date(Number(request.createdAt) || Date.now()))
  const archiveName = `${basename(root)}-before-rollback-${stamp}-${archiveId.slice(0, 8)}`
  const archiveDir = join(dirname(root), archiveName)

  // 步骤 1：先备份当前活动目录（仅当当前目录存在有效数据时归档）
  const hasCurrent = hasConfigProof(root)
  if (hasCurrent && !existsSync(archiveDir)) {
    let keepRoot = false
    try {
      renameSync(root, archiveDir)
      mkdirSync(root, { mode: 0o700 })
      // 移除归档中的 marker，确保该归档干净可再次恢复
      if (existsSync(join(archiveDir, rollbackMarker))) unlinkSync(join(archiveDir, rollbackMarker))
    } catch (error) {
      if (process.platform !== 'win32' || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      keepRoot = true
    }
    if (keepRoot) {
      mkdirSync(archiveDir, { mode: 0o700 })
      const rollbackUndo: Array<() => void> = []
      try {
        for (const name of readdirSync(root)) {
          if (!runtimeFiles.has(name)) archiveEntry(join(root, name), join(archiveDir, name), rollbackUndo)
        }
      } catch (error) {
        for (const undo of rollbackUndo.reverse()) undo()
        try { rmdirSync(archiveDir) } catch {}
        throw error
      }
    }
  } else if (!hasCurrent) {
    // 当前已无有效配置（如刚刚不保留备份重置后）：直接清理残留非运行文件即可
    for (const name of readdirSync(root)) {
      if (!runtimeFiles.has(name)) rmSync(join(root, name), { recursive: true, force: true, maxRetries: 4 })
    }
  }

  // 步骤 2：从历史快照非破坏性复制到当前目录（原历史目录原封不动保留）
  copyDirectory(sourceDir, root)
  if (existsSync(markerPath)) unlinkSync(markerPath)
  return { snapshotId: request.snapshotId, archivedCurrent: hasCurrent ? archiveDir : '' }
}
