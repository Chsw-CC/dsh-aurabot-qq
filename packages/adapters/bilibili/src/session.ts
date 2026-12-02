import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function sessionFile(dataDir: string, uid: string) {
  if (!/^\d{1,32}$/.test(uid)) throw Error('无效的哔哩哔哩 UID')
  return join(dataDir, 'adapter', 'adapter-bilibili', uid + '.json')
}

export function readSession(file: string): string | undefined {
  let raw: string
  try { raw = readFileSync(file, 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return; throw error }
  try {
    const { cookie } = JSON.parse(raw)
    if (typeof cookie === 'string' && cookie && !/[\r\n]/.test(cookie)) return cookie
  } catch { /* 避免 JSON 解析异常把 Cookie 片段带进日志。 */ }
  throw Error('哔哩哔哩登录缓存损坏，请重新扫码')
}

export function writeSession(file: string, cookie: string) {
  if (!cookie || /[\r\n]/.test(cookie)) throw Error('哔哩哔哩登录凭据无效')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, JSON.stringify({ cookie }) + '\n', { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
}
