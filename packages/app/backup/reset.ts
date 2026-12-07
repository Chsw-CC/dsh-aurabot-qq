import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmdirSync, rmSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { storageRoot } from '../../../src/core/store/layout.ts'
import { dshHome } from '../../../src/core/store/index.ts'
import { tempRoot, cacheDirectory } from '../../../src/core/store/temp.ts'
import { ROOT } from '../../../src/core/support/util/root.ts'

const marker = '.aurabot-reset-request.json'
const rollbackMarker = '.aurabot-rollback-request.json'
const runtimeFiles = new Set(['dev-build.pid', 'dsh-dev.err.log', 'dsh-dev.out.log', marker, rollbackMarker])
export const resetPending = () => existsSync(join(storageRoot(),marker))
export const rollbackPending = () => existsSync(join(storageRoot(), rollbackMarker))

export interface HistorySnapshot {
  id: string
  kind: 'reset' | 'rollback'
  label: string
  createdAt: number
  sizeBytes: number
  files: number
}

function resetRoot() {
  const dir = resolve(storageRoot())
  if (!isAbsolute(storageRoot()) || lstatSync(dir).isSymbolicLink() || relative(dir, realpathSync(dir)) !== '') throw Error('数据目录必须是独立的实际目录')
  for (const path of [homedir(), dshHome(), tmpdir(), ROOT, process.cwd()]) {
    const child = relative(dir, resolve(path))
    if (!child || (!isAbsolute(child) && child.split(/[\\/]/)[0] !== '..')) throw Error('不能重置系统、宿主或项目目录')
  }
  return dir
}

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

// On Windows an open directory handle can prevent renaming a whole subtree even
// when all its files are movable. A partially moved tree can be resumed in place.
function archiveEntry(source: string, target: string, rollback: Array<() => void>) {
  const entry = lstatSync(source)
  if (!existsSync(target)) {
    try {
      renameSync(source, target)
      rollback.push(() => renameSync(target, source))
      return
    }
    catch (error) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      mkdirSync(target)
      rollback.push(() => rmdirSync(target))
    }
  } else if (!entry.isDirectory() || entry.isSymbolicLink() || !lstatSync(target).isDirectory() || lstatSync(target).isSymbolicLink()) {
    throw Error('归档中已有同名条目：' + basename(target))
  }
  for (const name of readdirSync(source)) archiveEntry(join(source, name), join(target, name), rollback)
  try { rmdirSync(source); rollback.push(() => mkdirSync(source)) }
  catch (error) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code) || readdirSync(source).length) throw error
  }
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

function hasConfigProof(dir: string): boolean {
  return (
    (existsSync(join(dir, 'config', 'global.json')) && lstatSync(join(dir, 'config', 'global.json')).isFile()) ||
    (existsSync(join(dir, 'config.json')) && lstatSync(join(dir, 'config.json')).isFile())
  )
}

function measureDir(dir: string, depth = 0): { sizeBytes: number; files: number } {
  let sizeBytes = 0
  let files = 0
  if (depth > 8) return { sizeBytes, files }
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return { sizeBytes, files }
  }
  for (const name of entries) {
    if (runtimeFiles.has(name)) continue
    const full = join(dir, name)
    try {
      const st = lstatSync(full)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) {
        const sub = measureDir(full, depth + 1)
        sizeBytes += sub.sizeBytes
        files += sub.files
      } else if (st.isFile()) {
        sizeBytes += st.size
        files += 1
      }
    } catch {}
  }
  return { sizeBytes, files }
}

function copyDirectory(source: string, target: string) {
  if (!existsSync(target)) mkdirSync(target, { recursive: true, mode: 0o700 })
  for (const name of readdirSync(source)) {
    if (runtimeFiles.has(name)) continue
    const src = join(source, name)
    const dst = join(target, name)
    const st = lstatSync(src)
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) {
      copyDirectory(src, dst)
    } else if (st.isFile()) {
      copyFileSync(src, dst)
    }
  }
}

function snapshotPrefixes(root: string) {
  const base = basename(root)
  return {
    reset: base + '-before-reset-',
    rollback: base + '-before-rollback-',
  }
}

export function listHistorySnapshots(): HistorySnapshot[] {
  let root: string
  try {
    root = resetRoot()
  } catch {
    return []
  }
  const parent = dirname(root)
  if (!existsSync(parent)) return []
  const prefixes = snapshotPrefixes(root)
  const list: HistorySnapshot[] = []
  for (const name of readdirSync(parent)) {
    const kind = name.startsWith(prefixes.reset)
      ? 'reset'
      : name.startsWith(prefixes.rollback)
        ? 'rollback'
        : null
    if (!kind) continue
    const full = join(parent, name)
    try {
      const st = lstatSync(full)
      if (!st.isDirectory() || st.isSymbolicLink()) continue
      if (relative(full, realpathSync(full)) !== '') continue
      if (!hasConfigProof(full)) continue
      const stats = measureDir(full)
      list.push({
        id: name,
        kind,
        label: kind === 'reset' ? '重置前备份' : '回滚前自动备份',
        createdAt: Math.round(st.mtimeMs || st.birthtimeMs || Date.now()),
        sizeBytes: stats.sizeBytes,
        files: stats.files,
      })
    } catch {}
  }
  return list.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
}

function resolveSnapshotDir(root: string, snapshotId: string): string {
  if (!snapshotId || snapshotId.includes('/') || snapshotId.includes('\\') || snapshotId.includes('..')) {
    throw Error('历史快照名称无效')
  }
  const prefixes = snapshotPrefixes(root)
  if (!snapshotId.startsWith(prefixes.reset) && !snapshotId.startsWith(prefixes.rollback)) {
    throw Error('不支持恢复非 AuraBot 历史快照目录')
  }
  const full = join(dirname(root), snapshotId)
  if (!existsSync(full)) throw Error('找不到对应的历史快照')
  const st = lstatSync(full)
  if (!st.isDirectory() || st.isSymbolicLink() || relative(full, realpathSync(full)) !== '') {
    throw Error('历史快照目录无效')
  }
  if (!hasConfigProof(full)) throw Error('历史快照缺少有效配置文件')
  return full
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
  const stamp = new Date(Number(request.createdAt) || Date.now())
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14)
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
