import { lstatSync, readdirSync } from 'node:fs'

export function regular(path: string, directory = false) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return false
  if (!(directory ? stat.isDirectory() : stat.isFile())) throw Error('V1 数据路径含链接或特殊文件')
  return true
}

export const entries = (dir: string) =>
  regular(dir, true) ? readdirSync(dir, { withFileTypes: true }) : []
