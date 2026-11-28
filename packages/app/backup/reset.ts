import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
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
  if (!lstatSync(join(dir, 'config.json')).isFile()) throw Error('无法确认当前 AuraBot 数据目录')
  return dir
}

export function scheduleReset() {
  const root = resetRoot()
  if (!resetPending()) writeFileSync(join(root, marker), JSON.stringify({ root }), { flag: 'wx', mode: 0o600 })
}

export function cancelReset() {
  if (resetPending()) unlinkSync(join(resetRoot(), marker))
}

export function applyPendingReset() {
  if (!resetPending()) return
  const root = resetRoot()
  if (JSON.parse(readFileSync(join(root, marker), 'utf8')).root !== root) throw Error('重置请求与数据目录不符')
  const archive = join(dirname(root), basename(root) + '-before-reset-' + randomUUID())
  renameSync(root, archive)
  try {
    mkdirSync(root, { mode: 0o700 })
  } catch (error) {
    if (!existsSync(root)) renameSync(archive, root)
    throw error
  }
  unlinkSync(join(archive, marker))
  return archive
}
