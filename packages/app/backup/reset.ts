import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { dataDir, dshHome } from '../../../src/core/store/index.ts'
import { ROOT } from '../../../src/core/support/util/root.ts'

const marker = '.aurabot-reset-request.json'
export const resetPending = () => existsSync(dataDir(marker))

function resetRoot() {
  const dir = resolve(dataDir())
  if (!isAbsolute(dataDir()) || lstatSync(dir).isSymbolicLink() || relative(dir, realpathSync(dir)) !== '') throw Error('数据目录必须是独立的实际目录')
  for (const path of [homedir(), dshHome(), tmpdir(), ROOT, process.cwd()]) {
    const child = relative(dir, resolve(path))
    if (!child || (!isAbsolute(child) && child.split(/[\\/]/)[0] !== '..')) throw Error('不能重置系统、宿主或项目目录')
  }
  return dir
}

export function scheduleReset() {
  const root = resetRoot()
  if (resetPending()) return
  if (!lstatSync(join(root, 'config.json')).isFile()) throw Error('无法确认当前 AuraBot 数据目录')
  writeFileSync(join(root, marker), JSON.stringify({ root, id: randomUUID() }), { flag: 'wx', mode: 0o600 })
}

export function cancelReset() {
  if (!resetPending()) return
  const root = resetRoot()
  const archive = requestedArchive(root)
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
  const config = join(root, 'config.json')
  if (!lstatSync(resuming && !existsSync(config) ? join(archive, 'config.json') : config).isFile()) throw Error('无法确认当前 AuraBot 数据目录')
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
    const moved: string[] = []
    try {
      for (const name of readdirSync(root)) {
        if (name === marker) continue
        if (runtime.has(name)) continue
        if (existsSync(join(archive, name))) throw Error('归档中已有同名条目：' + name)
        renameSync(join(root, name), join(archive, name))
        moved.push(name)
      }
      for (const name of runtime) {
        if (existsSync(join(root, name))) copyFileSync(join(root, name), join(archive, name))
      }
      unlinkSync(join(root, marker))
      return archive
    } catch (cause) {
      for (const name of moved.reverse()) renameSync(join(archive, name), join(root, name))
      for (const name of runtime) if (existsSync(join(archive, name))) unlinkSync(join(archive, name))
      if (!resuming) rmdirSync(archive)
      throw cause
    }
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
