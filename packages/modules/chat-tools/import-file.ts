import { constants } from 'node:fs'
import { copyFile, mkdir, realpath, stat, unlink } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { workspaceDirOf } from '../../../src/core/config/workspace.ts'

export async function importWorkspaceFile(cfg, input: unknown) {
  if (typeof input !== 'string' || !isAbsolute(input) || !cfg.files?.enabled) throw Error('请提供允许导入文件的绝对路径，并开启文件发送。')
  const roots = [join(homedir(), 'Downloads'), ...(cfg.files.dirs || [])]
  const source = await realpath(input)
  const allowed = await Promise.all(roots.map(async root => {
    try {
      const rel = relative(await realpath(root), source)
      return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
    } catch { return false }
  }))
  if (!allowed.includes(true)) throw Error('文件需在下载目录或「允许发送的目录」内。')
  const limit = (Math.max(1, Number(cfg.files.maxMB) || 50)) * 1024 * 1024
  const info = await stat(source)
  if (!info.isFile() || info.size > limit) throw Error('请选择大小在文件发送上限以内的普通文件。')
  const workspace = workspaceDirOf(cfg)
  await mkdir(workspace, { recursive: true })
  const destination = join(await realpath(workspace), randomUUID() + '-' + basename(source))
  await copyFile(source, destination, constants.COPYFILE_EXCL)
  if ((await stat(destination)).size > limit) {
    await unlink(destination)
    throw Error('文件超过大小上限。')
  }
  return destination
}
