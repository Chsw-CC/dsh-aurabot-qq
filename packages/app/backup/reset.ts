import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmdirSync, rmSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { storageRoot } from '../../../src/core/store/layout.ts'
import { dshHome } from '../../../src/core/store/index.ts'
import { tempRoot, cacheDirectory } from '../../../src/core/store/temp.ts'
import { ROOT } from '../../../src/core/support/util/root.ts'

const marker = '.aurabot-reset-request.json'
export const resetPending = () => existsSync(join(storageRoot(),marker))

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
