import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { dataDir } from './index.ts'

// Separate users and DSH profiles even when the OS gives them the same temporary directory.
export function tempRoot() {
  const key = createHash('sha256').update(JSON.stringify([userInfo().username, resolve(dataDir())])).digest('hex').slice(0, 24)
  return join(realpathSync(tmpdir()), 'aurabot-' + key)
}

export function cacheDirectory(...parts: string[]) {
  const root = tempRoot()
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const stat = lstatSync(root)
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))) {
    throw new Error('AuraBot 临时目录权限不正确')
  }
  const directory = join(root, ...parts)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  return directory
}
