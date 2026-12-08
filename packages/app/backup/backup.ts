// 一键备份：把数据目录打成一个 zip，换电脑时导入，下次启动替换。
//
// 恢复不能在运行中做：插件内存里的配置和状态随时会写回去，把刚恢复的文件盖掉。所以导入只解到
// .restore/，启动时在读配置之前才换上去，被换掉的文件挪到 backups/pre-restore-*/，随时能找回。

import { randomUUID } from 'node:crypto'
import { open, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { BigIntStats } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'
import { homedir } from 'node:os'
import { join, parse, relative } from 'node:path'
import { storageRoot, organized, layoutPath } from '../../../src/core/store/layout.ts'
import { backupSettings } from '../../../src/core/config/state/files.ts'
import { dataDir, dshHome } from '../../../src/core/store/index.ts'
import { readLegacyMemory, MEMORY_FILES } from '../../../src/core/store/migrations/persona-memory.ts'
import type { Database } from 'minato'
import { readEntries, readEntry } from './zip-read.ts'
import { dosTime, localHeader, centralHeader } from './zip-write.ts'

/** 已校验的目录边界：真实路径 + 目录身份，之后每次访问都比对。 */
interface Boundary { root: string; id: string }

/** checkPath 的结果。info / key 为 null 表示路径不存在。 */
interface CheckedPath { path: string; info: BigIntStats | null; key: string | null; parentKey?: string }

/** 已确认身份的文件（相对路径 + 身份串）。 */
interface FileRef { rel: string; key: string | null }

/** 一定存在的路径：校验通过后才能拿到。 */
interface CheckedFile extends CheckedPath { info: BigIntStats; key: string }

/** 遍历出来的普通文件：比 FileRef 多一个「当前 inode 串」，写入前再比对一次。 */
interface WalkedFile extends FileRef { id: string }

/** zip 目录项（写出侧）。 */
export interface ZipEntry { name: string; method: number; time: number; date: number; crc: number; packed: number; size: number; offset: number }

/** 从备份里读出的目录项（读入侧）：多 flags 与数据起始偏移。 */
export interface ZipReadEntry extends ZipEntry { flags: number; start: number }

/** 备份清单（aurabot-backup.json）。老备份可能缺字段，所以可选。 */
interface BackupManifest {
  schema: number
  app: string
  version?: string
  createdAt?: string
  configOnly?: boolean
  dataDir?: string
  home?: string
  workspaceDir?: string
  platform?: string
  market?: string[]
  sessions?: number
  files?: number
  bytes?: number
  skipped?: string[]
  excluded?: string[]
}

/** 打进 zip 的队列项：普通文件带 base + entry，记忆快照直接带内容。 */
interface BackupQueueItem { name: string; base?: Boundary; entry?: WalkedFile; captured?: Buffer }

/** createBackup 的入参。 */
export interface CreateBackupOptions {
  database?:Database
  version?: string
  workspaceDir?: string
  now?: Date
  onProgress?: (progress: { done: number; total: number }) => void
  configOnly?: boolean
}

/** createBackup 的返回值。 */
export interface BackupResult {
  file: string
  name: string
  files: number
  bytes: number
  skipped: string[]
  market: string[]
  sessions: number
  configOnly: boolean
}

/** 备份里读出来的清单。 */
export interface ParsedManifest extends BackupManifest { schema: number; app: string }

/** 错误对象上的 code（Node 的 errno / 自定义标记）。 */
function errorCode (error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: string }).code : undefined
}

export const MANIFEST = 'aurabot-backup.json'
const SCHEMA = 1
export const MAX_ZIP = 0xfffffff0 // 没做 zip64：超过 4GB 明确报错，不生成坏文件
export const MAX_FILE = 2 ** 31 - 1 // Buffer 和 readFile 的边界
export const DEFLATE_MAX = 64 * 1024 * 1024
export const MAX_EXPANDED = 8 * 1024 ** 3
export const MAX_DIRECTORY = 32 * 1024 ** 2
export const MAX_MANIFEST = 8 * 1024 ** 2
const STORE_EXT = /\.(png|jpe?g|gif|webp|mp3|mp4|m4a|ogg|opus|webm|zip|7z|rar|pth|index|onnx|safetensors)$/i

/**
 * 不进备份的东西。logs、缓存没有价值；edge-profile 是浏览器资料，登录态绑定这台电脑，
 * 带过去也用不了。市场模块不打包，恢复后按名单重新下载。
 */
const SKIP = ['.backup', 'backups', '.restore', '.restore-sessions', '.restore-pending.json', '.restore-modules.json', 'logs', 'tmp', 'voice-cache', 'archive-cache']
// 仅配置备份：媒体不进包，但保留体积很小的聊天流水和当前工作区 DSH 会话
const CONFIG_ONLY_SKIP = ['imagegen', 'stickers', 'video-out', 'bili-shots', 'module-homes/chat/models/debouncer-small']
// 记忆库在根目录（数据归属人格），其他人格的在 persona-data/<id>/，两处一样对待
const memoryPrefix = (rel: string): string => rel.match(/^persona-data\/[^/]+\//)?.[0] || ''
const memoryRel = (rel: string): string => rel.slice(memoryPrefix(rel).length)
export const skipped = (rel: string): boolean => /^(?:modules-data|data\/plugins)\/(?:@aurabot-plugin\/)?adapter-bilibili\/(?:instances\/[^/]+\/)?adapter\/adapter-bilibili(?:\/|$)/.test(rel) || SKIP.some((s) => rel === s || rel.startsWith(s + '/')) || rel.split('/').some(part => part === 'node_modules' || part === '.aurabot-cache') || rel.endsWith('.tmp') || memoryRel(rel) === 'memory.sqlite-shm' || memoryRel(rel).startsWith('memory.sqlite.migrating')

// 旧版生活推进的暂存可能仍在数据目录。只在导出时排除，历史归档仍可导入。
const LIFE_UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const LEGACY_LIFE_TEMP = [
  new RegExp(`^modules-data/life-advance/state-v2\\.json(?:\\.before-restore\\.(?:seq-)?\\d+-${LIFE_UUID}\\.bak)?\\.tmp-${LIFE_UUID}$`, 'u'),
  new RegExp(`^life-advance\\.state-v2\\.stage\\.${LIFE_UUID}\\.[a-f0-9]{64}\\.[a-f0-9]{64}$`, 'u'),
  /^life-advance\.state-v2\.aborted$/u,
]

const fileId = (st: BigIntStats): string => [st.dev, st.ino, st.birthtimeNs].join(':')
// Windows 可能在重用文件名时沿用旧创建时间，移动前后只比对卷和文件编号。
const sameRenamedFile = (before: BigIntStats, after: BigIntStats): boolean => before.dev === after.dev && before.ino === after.ino
export const unsafePath = (rel: string): Error => new Error('不安全或已变化的备份路径：' + rel)

function dataBoundary (path: string): Boundary {
  const root = realpathSync.native(path)
  const info = lstatSync(root, { bigint: true })
  if (!info.isDirectory()) throw unsafePath(path)
  return { root, id: fileId(info) }
}

function checkPath (base: Boundary, rel: string, { directory = false, create = false }: { directory?: boolean; create?: boolean } = {}): CheckedPath {
  if (rel ? !safeName(rel) : !directory) throw unsafePath(rel)
  const root = lstatSync(base.root, { bigint: true })
  if (!root.isDirectory() || fileId(root) !== base.id || relative(base.root, realpathSync.native(base.root))) {
    throw unsafePath(rel)
  }
  const mapped = base.root === storageRoot() && organized() ? layoutPath(rel) : rel
  const parts = mapped ? mapped.split('/') : []
  const target = join(base.root, ...parts)
  const ids = [base.id]
  let path = base.root
  let info = root
  for (const [index, part] of parts.entries()) {
    path = join(path, part)
    const isDir = directory || index < parts.length - 1
    info = lstatSync(path, { bigint: true, throwIfNoEntry: false })
    if (!info && create && isDir) {
      try { mkdirSync(path) } catch (error) { if (error.code !== 'EEXIST') throw error }
      info = lstatSync(path, { bigint: true })
    }
    if (!info) return { path: target, info: null, key: null }
    if (isDir ? !info.isDirectory() : !info.isFile()) throw unsafePath(rel)
    ids.push(fileId(info))
  }
  if (relative(path, realpathSync.native(path))) throw unsafePath(rel)
  return { path, info, key: ids.join('/'), parentKey: ids.slice(0, -1).join('/') }
}

async function walk (base: Boundary, rel: string, out: WalkedFile[], skippedFiles: string[], market: string[] = [], extraSkip: string[] = [], parentKey?: string, prefixLength = 0): Promise<void> {
  const dir = checkPath(base, rel, { directory: true })
  if (!dir.info || (parentKey && dir.parentKey !== parentKey)) throw unsafePath(rel)
  const items = await readdir(dir.path, { withFileTypes: true })
  if (!rel && base.root === storageRoot() && organized()) {
    for(const name of ['modules','modules-data','module-homes','sessions.json','owned-sessions.jsonl','chatlog','audit']){
      const path=dataDir(name)
      const stat=lstatSync(path,{throwIfNoEntry:false})
      if(stat)items.push(Object.assign(stat,{name}) as unknown as typeof items[number])
    }
  }
  if (checkPath(base, rel, { directory: true }).key !== dir.key) throw unsafePath(rel)
  for (const item of items) {
    const path = rel ? rel + '/' + item.name : item.name
    const entryName = path.slice(prefixLength)
    if (skipped(entryName) || extraSkip.some((s) => entryName === s || entryName.startsWith(s + '/')) || item.isSymbolicLink()) continue
    try {
      if (item.isDirectory()) {
        if (/^modules\/[^/]+$/.test(entryName) && checkPath(base, path + '/' + SOURCE_FILE).info) {
          market.push(item.name)
          continue
        }
        await walk(base, path, out, skippedFiles, market, extraSkip, !rel && base.root === storageRoot() && organized() ? undefined : dir.key, prefixLength)
      } else if (item.isFile()) {
        const entry = checkPath(base, path)
        if (!entry.info || (entry.parentKey !== dir.key && !(base.root === storageRoot() && organized() && !rel))) throw unsafePath(path)
        out.push({ rel: path, key: entry.key, id: fileId(entry.info) })
      }
    } catch {
      skippedFiles.push(entryName)
    }
  }
}

async function readBackupFile (base: Boundary, entry: WalkedFile): Promise<{ data: Buffer; mtime: Date }> {
  const verify = () => {
    const actual = checkPath(base, entry.rel)
    if (actual.key !== entry.key) throw unsafePath(entry.rel)
    return actual.path
  }
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  const file = await open(verify(), flags)
  try {
    const before = await file.stat({ bigint: true })
    if (!before.isFile() || fileId(before) !== entry.id) throw unsafePath(entry.rel)
    verify()
    if (before.size > BigInt(MAX_FILE)) throw new Error('备份文件过大')
    const data = Buffer.allocUnsafe(Number(before.size))
    let pos = 0
    while (pos < data.length) {
      const { bytesRead } = await file.read(data, pos, data.length - pos, pos)
      if (!bytesRead) throw unsafePath(entry.rel)
      pos += bytesRead
    }
    const after = await file.stat({ bigint: true })
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      throw unsafePath(entry.rel)
    }
    verify()
    return { data, mtime: before.mtime }
  } finally { await file.close() }
}

const backupsDir = () => dataDir('backups')
const stageDir = () => dataDir('.restore')
const sessionStage = () => dataDir('.restore-sessions')
const pendingFile = () => dataDir('.restore-pending.json')
const modulesFile = () => dataDir('.restore-modules.json')
const SOURCE_FILE = '.aurabot-source.json'

/** DSH 存会话的目录名：工作区路径里的分隔符换成 -，其余特殊字符写成 ~十六进制。 */
export function sessionDirName (cwd: string): string {
  const body = [...String(cwd).replace(/[\\/]+$/, '')].map((ch) => {
    if (/[\\/:]/.test(ch)) return '-'
    return /[A-Za-z0-9._-]/.test(ch) ? ch : '~' + (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')
  }).join('').replace(/-{2,}/g, '-')
  return `--${body}--`
}

export function safeName (name: string): boolean {
  if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false
  return name.split('/').every((seg) => seg && seg !== '.' && seg !== '..'
    && (process.platform !== 'win32' || (!/[<>:"|?*\x00-\x1f]|[ .]$/u.test(seg)
      && !/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(seg))))
}

/** 打包数据目录，返回 { file, name, files, bytes, skipped }。configOnly = 只带配置/记忆/人格等文本数据，不带媒体、聊天流水和 DSH 会话。 */
export async function createBackup ({ database, version = '', workspaceDir = '', now = new Date(), onProgress = () => {}, configOnly = false }: CreateBackupOptions = {}): Promise<BackupResult> {
  const root = storageRoot()
  await mkdir(root, { recursive: true })
  const data = dataBoundary(root)
  checkPath(data, 'backups', { directory: true, create: true })
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13)
  const name = `aurabot-${configOnly ? 'config' : 'backup'}-${stamp}.zip`
  const finalRel = 'backups/' + name
  const tmpRel = finalRel + '.' + randomUUID() + '.tmp'
  const final = checkPath(data, finalRel).path
  const tmp = checkPath(data, tmpRel).path
  const market: string[] = []
  const walked: WalkedFile[] = []
  const skippedFiles: string[] = []
  await walk(data, '', walked, skippedFiles, market, configOnly ? CONFIG_ONLY_SKIP : [])
  // 在同一个同步临界区取主库、WAL 和 JSON 回退状态，后续异步打包只读快照。
  // 记忆快照失败必须让备份失败，不能把缺一半的记忆库当成功交给用户。
  const memoryRoots = ['', ...new Set(walked.map(({ rel }) => memoryPrefix(rel)).filter(Boolean))]
  for (const prefix of memoryRoots) for (const rel of MEMORY_FILES) checkPath(data, prefix + rel)
  const memoryFiles = new Map<string,Buffer>()
  if (database?.tables.bot_memory) {
    const rows = await database.get('bot_memory', {})
    if (rows.length) {
      memoryFiles.set(
        'bot-memory-restore.json',
        Buffer.from(JSON.stringify(rows.map(({ scope, state }) => ({ scope, state })))),
      )
    }
  }
  if (database?.tables.persona_memory) {
    for (const {scope,state} of await database.get('persona_memory',{})) {
      if (scope && !safeName(scope) || scope.includes('/')) throw Error('无效的人格标识')
      memoryFiles.set((scope ? 'persona-data/'+scope+'/' : '')+'memory-restore.json',Buffer.from(JSON.stringify(state)))
    }
  }
  for (const prefix of memoryRoots) {
    const name = prefix+'memory-restore.json'
    if (memoryFiles.has(name)) continue
    const state = await readLegacyMemory(prefix ? dataDir(prefix.slice(0,-1)) : dataDir())
    if (state) memoryFiles.set(name,Buffer.from(JSON.stringify(state)))
  }
  const files = walked.filter(({ rel }) => !memoryFiles.has(rel) && !MEMORY_FILES.includes(memoryRel(rel)) && !LEGACY_LIFE_TEMP.some((pattern) => pattern.test(rel)))
  const queue: BackupQueueItem[] = files.map((entry) => ({ base: data, entry, name: 'data/' + entry.rel }))
  if(organized()){
    queue.push({name:'data/config.json',captured:Buffer.from(JSON.stringify(backupSettings()))})
    for (const folder of ['mappings', 'logs']) {
      const origin = join(root, folder)
      if (relative(origin, realpathSync.native(origin))) throw unsafePath(folder)
      const boundary = dataBoundary(origin)
      if (!checkPath(boundary, 'personas', { directory: true }).info) continue
      const entries: WalkedFile[] = []
      await walk(boundary, 'personas', entries, skippedFiles)
      for (const entry of entries) {
        const match = folder === 'mappings'
          ? /^personas\/([^/]+)\/(sessions\.json)$/.exec(entry.rel)
          : /^personas\/([^/]+)\/chat\/(.+)$/.exec(entry.rel)
        if (match) queue.push({base: boundary, entry, name: 'data/persona-data/' + match[1] + '/' + (folder === 'logs' ? 'chatlog/' : '') + match[2]})
      }
    }
  }
  for (const [rel, captured] of memoryFiles) queue.push({ name: 'data/' + rel, captured })
  const sessionFiles: WalkedFile[] = []
  if (workspaceDir && existsSync(dshHome())) {
    const home = dataBoundary(dshHome())
    const sessionRel = 'sessions/' + sessionDirName(workspaceDir)
    if (checkPath(home, sessionRel, { directory: true }).info) {
      await walk(home, sessionRel, sessionFiles, skippedFiles, [], [], undefined, sessionRel.length + 1)
      for (const entry of sessionFiles) {
        queue.push({ base: home, entry, name: 'dsh-sessions/' + entry.rel.slice(sessionRel.length + 1) })
      }
    }
  }
  const total = queue.length
  const fh = await open(checkPath(data, tmpRel).path, 'wx', 0o600)
  let tempKey: string | null = null
  const entries: ZipEntry[] = []
  let offset = 0
  const put = async (entryName: string, data: Buffer, at: Date): Promise<void> => {
    const method = data.length <= DEFLATE_MAX && !STORE_EXT.test(entryName) ? 8 : 0
    const body = method === 8 ? deflateRawSync(data) : data
    const { time, date } = dosTime(at)
    const entry: ZipEntry = { name: entryName, method, time, date, crc: crc32(data), packed: body.length, size: data.length, offset }
    const head = localHeader(entry)
    if (offset + head.length + body.length > MAX_ZIP) throw new Error('数据超过 4GB，一个备份放不下')
    await fh.write(head)
    await fh.write(body)
    offset += head.length + body.length
    entries.push(entry)
  }
  try {
    const temporary = checkPath(data, tmpRel)
    if (!temporary.info || fileId(temporary.info) !== fileId(await fh.stat({ bigint: true }))) throw unsafePath(tmpRel)
    tempKey = temporary.key
    let done = 0
    let bytes = 0
    for (const item of queue) {
      const entryName = item.name
      if (item.captured && item.captured.length > MAX_FILE) throw new Error('记忆数据库过大，无法完整备份')
      const contents = item.captured
        ? { data: item.captured, mtime: now }
        : item.base && item.entry ? await readBackupFile(item.base, item.entry).catch(() => null) : null
      if (contents) {
        if (bytes + contents.data.length > MAX_EXPANDED) throw new Error('备份展开大小超过限制')
        await put(entryName, contents.data, contents.mtime)
        bytes += contents.data.length
      } else {
        skippedFiles.push(entryName.slice(entryName.indexOf('/') + 1))
      }
      onProgress({ done: ++done, total })
      await new Promise((r) => setImmediate(r))
    }
    const sessions = entries.filter((entry) => entry.name.startsWith('dsh-sessions/')).length
    const manifest: BackupManifest = { schema: SCHEMA, app: 'aurabot', version, createdAt: now.toISOString(), configOnly: Boolean(configOnly), dataDir: root, home: homedir(), workspaceDir, market, sessions, platform: process.platform, files: entries.length, bytes, skipped: skippedFiles, excluded: configOnly ? CONFIG_ONLY_SKIP : [] }
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2))
    if (manifestBytes.length > MAX_MANIFEST || bytes + manifestBytes.length > MAX_EXPANDED) {
      throw new Error('备份清单或展开大小超过限制')
    }
    await put(MANIFEST, manifestBytes, now)
    if (entries.length > 0xffff) throw new Error('文件太多，一个备份放不下')
    const directorySize = entries.reduce((sum, entry) => sum + 46 + Buffer.byteLength(entry.name), 0)
    if (directorySize > MAX_DIRECTORY || offset + directorySize + 22 > MAX_ZIP) throw new Error('备份目录或文件过大')
    const central = Buffer.concat(entries.map(centralHeader))
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(central.length, 12)
    end.writeUInt32LE(offset, 16)
    await fh.write(Buffer.concat([central, end]))
    await fh.close()
    if (checkPath(data, tmpRel).key !== tempKey) throw unsafePath(tmpRel)
    checkPath(data, finalRel)
    await rename(tmp, final)
    return { file: final, name, files: entries.length - 1, bytes, skipped: skippedFiles, market, sessions, configOnly: Boolean(configOnly) }
  } catch (error) {
    await fh.close().catch(() => {})
    try {
      if (tempKey && checkPath(data, tmpRel).key === tempKey) await rm(tmp, { force: true })
    } catch { /* 文件身份改变时保留待管理员核对。 */ }
    throw error
  }
}

let restoreInProgress = false

async function withRestoreStage<T> (run: () => Promise<T>): Promise<T> {
  if (restoreInProgress) throw new Error('另一个备份正在暂存')
  restoreInProgress = true
  try { return await run() } finally { restoreInProgress = false }
}

async function openCheckedOutput (data: Boundary, rel: string): Promise<{ file: FileHandle; key: string }> {
  const file = await open(checkPath(data, rel).path, 'wx', 0o600)
  try {
    const opened = await file.stat({ bigint: true })
    const named = checkPath(data, rel)
    if (!opened.isFile() || opened.nlink !== 1n || !named.info || fileId(named.info) !== fileId(opened)) {
      throw unsafePath(rel)
    }
    return { file, key: named.key }
  } catch (error) {
    await file.close()
    throw error
  }
}

function verifyFile (data: Boundary, entry: FileRef): CheckedFile {
  const named = checkPath(data, entry.rel)
  if (!named.info || !named.key || named.key !== entry.key) throw unsafePath(entry.rel)
  return { ...named, info: named.info, key: named.key }
}

function removeChecked (data: Boundary | undefined, rel: string, directory = false): void {
  if (!data) return
  try { rmSync(checkPath(data, rel, { directory }).path, { force: true, recursive: directory }) }
  catch { /* 只清理仍在已校验目录内的暂存。 */ }
}

function publishStage (data: Boundary, job: string): void {
  const plan = ([
    { rel: '.restore', name: 'data', directory: true },
    { rel: '.restore-sessions', name: 'sessions', directory: true },
    { rel: '.restore-pending.json', name: 'pending.json', directory: false },
  ]).map((item) => ({
    ...item,
    current: checkPath(data, item.rel, { directory: item.directory }),
    incoming: checkPath(data, job + '/' + item.name, { directory: item.directory }),
  }))
  runRestoreMoves((move) => {
    for (const { rel, name, directory, current, incoming } of plan) {
      if (current.info) move(data, { rel, key: current.key }, data, job + '/old-' + name, directory)
      if (incoming.info) move(data, { rel: job + '/' + name, key: incoming.key }, data, rel, directory)
    }
  })
}

async function stageBackup (path: string, received?: { data: Boundary } & FileRef): Promise<{ ok: true; files: number } & BackupManifest> {
  const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (received ? (constants.O_NOFOLLOW ?? 0) : 0)
  const fh = await open(path, flags)
  let data: Boundary | undefined
  let job: string | undefined
  let keepJob = false
  try {
    const opened = await fh.stat({ bigint: true })
    if (!opened.isFile() || opened.size > BigInt(MAX_ZIP)) throw new Error('不是有效的备份文件')
    if (received && fileId(verifyFile(received.data, received).info) !== fileId(opened)) throw unsafePath(received.rel)
    const entries = await readEntries(fh, Number(opened.size))
    const head = entries.find((entry) => entry.name === MANIFEST)
    if (!head) throw new Error('这不是 Aurabot 的备份文件')
    if (!entries.some((entry) => entry.name === 'data/config.json')) throw new Error('备份里没有配置文件')
    const manifest = JSON.parse((await readEntry(fh, head)).toString('utf8')) as BackupManifest
    if (manifest.schema !== SCHEMA || manifest.app !== 'aurabot') throw new Error('这个备份的格式认不出来，先更新插件')
    const { createdAt, version, dataDir: oldData, home, workspaceDir, platform, market = [], sessions = 0 } = manifest
    if ([oldData, home, workspaceDir].some((value) => value !== undefined && typeof value !== 'string')
        || !Array.isArray(market) || market.some((id) => typeof id !== 'string')) throw new Error('备份清单格式无效')

    await mkdir(dataDir(), { recursive: true })
    data = dataBoundary(storageRoot())
    job = '.restore-stage-' + randomUUID() + '.tmp'
    mkdirSync(checkPath(data, job, { directory: true }).path, { mode: 0o700 })
    let files = 0
    for (const entry of entries) {
      if (entry === head) continue
      const session = entry.name.startsWith('dsh-sessions/')
      const rel = job + '/' + (session ? 'sessions/' : 'data/') + entry.name.slice(session ? 13 : 5)
      checkPath(data, rel.slice(0, rel.lastIndexOf('/')), { directory: true, create: true })
      const { file, key } = await openCheckedOutput(data, rel)
      try { await readEntry(fh, entry, file) } finally { await file.close() }
      verifyFile(data, { rel, key })
      files++
    }
    // Older archives carry per-persona files. Stage them as explicit restore snapshots
    // so an existing row in the active database is replaced on startup.
    const names = new Set(entries.map(entry => entry.name))
    const legacyRoots = new Set([...names].filter(name => name.startsWith('data/') &&
      ['memory.sqlite', 'memories.json'].includes(memoryRel(name.slice(5)))).map(name => memoryPrefix(name.slice(5))))
    for (const prefix of legacyRoots) {
      if (names.has('data/' + prefix + 'memory-restore.json')) continue
      const rel = job + '/data' + (prefix ? '/' + prefix.slice(0, -1) : '')
      const dir = checkPath(data, rel, {directory:true}).path
      const state = await readLegacyMemory(dir)
      if (!state) continue
      const target = rel + '/memory-restore.json'
      const {file, key} = await openCheckedOutput(data, target)
      try { await file.writeFile(JSON.stringify(state)) } finally { await file.close() }
      verifyFile(data, {rel:target, key})
    }
    const current = await fh.stat({ bigint: true })
    if (opened.size !== current.size || opened.mtimeNs !== current.mtimeNs || opened.ctimeNs !== current.ctimeNs) {
      throw new Error('备份文件在读取期间已变化')
    }
    const pending = job + '/pending.json'
    const { file, key } = await openCheckedOutput(data, pending)
    try {
      await file.writeFile(JSON.stringify({ at: Date.now(), files, createdAt, version, dataDir: oldData, home, workspaceDir, platform, market, sessions }, null, 2))
    } finally { await file.close() }
    verifyFile(data, { rel: pending, key })
    publishStage(data, job)
    return { ok: true, files, schema: SCHEMA, app: 'aurabot', createdAt, version, platform, market, sessions, skipped: manifest.skipped || [] }
  } catch (error) {
    keepJob = errorCode(error) === 'RESTORE_ROLLBACK_FAILED'
    throw error
  } finally {
    if (job && !keepJob) removeChecked(data, job, true)
    await fh.close()
  }
}

/** 校验备份并暂存，下次启动才换上去。 */
export function stageRestore (path: string): Promise<{ ok: true; files: number } & BackupManifest> {
  return withRestoreStage(() => stageBackup(path))
}

function listFiles (base: Boundary, rel: string, out: FileRef[] = []): FileRef[] {
  const dir = checkPath(base, rel, { directory: true })
  if (!dir.info) throw unsafePath(rel)
  for (const item of readdirSync(dir.path, { withFileTypes: true })) {
    const child = rel + '/' + item.name
    if (item.isDirectory()) listFiles(base, child, out)
    else {
      const file = checkPath(base, child)
      if (!file.info || file.info.nlink !== 1n) throw unsafePath(child)
      out.push({ rel: child, key: file.key })
    }
  }
  return out
}

function moveChecked (source: Boundary, file: FileRef, destination: Boundary, rel: string, directory = false): FileRef {
  const parent = rel.slice(0, Math.max(0, rel.lastIndexOf('/')))
  checkPath(destination, parent, { directory: true, create: true })
  const from = checkPath(source, file.rel, { directory })
  const to = checkPath(destination, rel, { directory, create: !directory })
  if (from.key !== file.key || to.info) throw unsafePath(rel)
  let copied = false
  try {
    renameSync(from.path, to.path)
  } catch (error) {
    if (directory || errorCode(error) !== 'EXDEV') throw error
    if (checkPath(source, file.rel).key !== file.key || checkPath(destination, rel).info) throw unsafePath(rel)
    copyFileSync(from.path, to.path, constants.COPYFILE_EXCL)
    if (checkPath(source, file.rel).key !== file.key) throw unsafePath(file.rel)
    rmSync(from.path)
    copied = true
  }
  const moved = checkPath(destination, rel, { directory })
  if (!moved.info || (!copied && !(from.info && sameRenamedFile(from.info, moved.info)))) throw unsafePath(rel)
  return { rel, key: moved.key }
}

/** 一次恢复里执行的单个移动。 */
type MoveFn = (source: Boundary, file: FileRef, destination: Boundary, rel: string, directory?: boolean) => void

/** 已执行的一步移动，失败时按反序回退。 */
interface MovedStep { source: Boundary; file: FileRef; destination: Boundary; placed: FileRef; directory: boolean }

function runRestoreMoves (run: (move: MoveFn) => void): void {
  const moved: MovedStep[] = []
  const move: MoveFn = (source, file, destination, rel, directory = false) => {
    const placed = moveChecked(source, file, destination, rel, directory)
    moved.push({ source, file, destination, placed, directory })
  }
  try {
    run(move)
  } catch (error) {
    const failed: string[] = []
    for (const step of moved.reverse()) {
      try { moveChecked(step.destination, step.placed, step.source, step.file.rel, step.directory) } catch { failed.push(String(step.file.rel)) }
    }
    if (failed.length) {
      throw Object.assign(new Error('恢复中断，无法安全回退：' + failed.join(', '), { cause: error }), { code: 'RESTORE_ROLLBACK_FAILED' })
    }
    throw error
  }
}

function finalConfig (data: Boundary, file: FileRef, info: BackupManifest, root: string, workspaceDir?: string | null): string | null {
  const original = readFileSync(verifyFile(data, file).path, 'utf8')
  const esc = (s: string): string => JSON.stringify(s).slice(1, -1)
  const adjusted = info.dataDir && info.dataDir !== root ? original.replaceAll(esc(info.dataDir), esc(root)) : original
  const parsed: unknown = JSON.parse(adjusted)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('备份配置格式无效')
  // Restoring an archive must not restore an earlier owner's authorization revision.
  const config = parsed as Record<string, unknown>
  const revoked = Object.hasOwn(config, 'ownerAuthorization')
  if (revoked) delete config.ownerAuthorization
  if (workspaceDir) return JSON.stringify({ ...parsed, workspaceDir }, null, 2)
  if (revoked) return JSON.stringify(config, null, 2)
  return adjusted === original ? null : adjusted
}

function preparedFile (data: Boundary, rel: string, content: string): FileRef {
  writeFileSync(checkPath(data, rel).path, content, { flag: 'wx', mode: 0o600 })
  return { rel, key: checkPath(data, rel).key }
}

/** 启动时、读配置之前应用暂存备份。 */
export function applyPendingRestore (now = Date.now()): number {
  if (restoreInProgress) throw new Error('另一个备份正在暂存')
  const root = storageRoot()
  if (!existsSync(root)) return 0
  const data = dataBoundary(root)
  const pendingRel = '.restore-pending.json'
  const pending = checkPath(data, pendingRel)
  if (!pending.info) return 0
  const info = JSON.parse(readFileSync(pending.path, 'utf8')) as BackupManifest
  const keep = 'backups/pre-restore-' + now
  const files = listFiles(data, '.restore').map((file) => ({ file, rel: file.rel.slice('.restore/'.length) }))
  const config = files.find(({ rel }) => rel === 'config.json')
  if (!config) throw unsafePath('config.json')
  // 备份里带了哪几个记忆库（根目录、persona-data/<id>/）：这些库的主库、WAL、SHM、JSON 整组换掉
  const restoreMemory = new Set<string>(files.filter(({ rel }) => ['memory.sqlite', 'memories.json', 'memory-restore.json'].includes(memoryRel(rel))).map(({ rel }) => memoryPrefix(rel)))
  const restoredMemory = (rel: string): boolean => MEMORY_FILES.includes(memoryRel(rel)) && restoreMemory.has(memoryPrefix(rel))
  const targets = new Set<string>(files.map(({ rel }) => rel))
  for (const prefix of restoreMemory) for (const rel of MEMORY_FILES) targets.add(prefix + rel)
  const modulesRel = '.restore-modules.json'
  if (info.market?.length) targets.add(modulesRel)

  // 全批预检后才挪动文件，拒绝目标和留底路径中的链接及非预期文件类型。
  const originals = new Map<string, FileRef>()
  for (const rel of targets) {
    const current = checkPath(data, rel)
    if (checkPath(data, keep + '/' + rel).info) throw unsafePath(rel)
    if (current.info) originals.set(rel, { rel, key: current.key })
  }
  const sessions = planSessionRestore(data, info)
  const configText = finalConfig(data, config.file, info, root, sessions?.target)
  const job = '.restore-apply-' + randomUUID() + '.tmp'
  mkdirSync(checkPath(data, job, { directory: true }).path, { mode: 0o700 })
  let keepJob = false
  try {
    if (configText !== null) config.file = preparedFile(data, job + '/config.json', configText)
    const modules = info.market?.length ? preparedFile(data, job + '/modules.json', JSON.stringify(info.market)) : null
    const priorConfig = organized() && !checkPath(data, 'config.json').info
      ? preparedFile(data, job + '/previous-config.json', JSON.stringify(backupSettings()))
      : undefined
    runRestoreMoves((move) => {
      if (priorConfig) move(data, priorConfig, data, keep + '/config.json')
      const saveOriginal = (rel: string): void => {
        const current = originals.get(rel)
        if (current) move(data, current, data, keep + '/' + rel)
      }
      for (const prefix of restoreMemory) for (const rel of MEMORY_FILES) saveOriginal(prefix + rel)
      for (const { file, rel } of files) {
        if (!restoredMemory(rel)) saveOriginal(rel)
        move(data, file, data, rel)
      }
      if (sessions?.target) {
        mkdirSync(sessions.target, { recursive: true })
        for (const { file, rel } of sessions.files) {
          if (!checkPath(sessions.home, rel).info) move(data, file, sessions.home, rel)
        }
      }
      if (modules) {
        saveOriginal(modulesRel)
        move(data, modules, data, modulesRel)
      }
      // 最后移走待恢复标记，之后的清理失败不改变已提交的恢复结果。
      move(data, { rel: pendingRel, key: pending.key }, data, job + '/committed.json')
    })
    if (sessions) removeChecked(data, '.restore-sessions', true)
    removeChecked(data, '.restore', true)
    return files.length
  } catch (error) {
    keepJob = errorCode(error) === 'RESTORE_ROLLBACK_FAILED'
    throw error
  } finally {
    if (!keepJob) removeChecked(data, job, true)
  }
}

/** 会话按归档工作区放回 DSH 的 sessions 目录，已有的同名会话保留。 */
interface SessionRestorePlan { target: string | null; home: Boundary; files: Array<{ file: FileRef; rel: string }> }

function planSessionRestore (data: Boundary, info: BackupManifest): SessionRestorePlan | null {
  if (!info.workspaceDir || !checkPath(data, '.restore-sessions', { directory: true }).info) return null
  let target = info.workspaceDir
  if (info.home && target.toLowerCase().startsWith(info.home.toLowerCase())) target = homedir() + target.slice(info.home.length)
  if (!existsSync(parse(target).root)) return { target: null, home: data, files: [] }
  const homeRoot = dshHome()
  mkdirSync(homeRoot, { recursive: true })
  const home = dataBoundary(homeRoot)
  const directory = 'sessions/' + sessionDirName(target)
  const files = listFiles(data, '.restore-sessions').map((file) => {
    const rel = directory + '/' + file.rel.slice('.restore-sessions/'.length)
    checkPath(home, rel)
    return { file, rel }
  })
  return { target, home, files }
}

/** 恢复后还没下载的市场模块。 */
export function pendingModules (): string[] {
  try { return JSON.parse(readFileSync(modulesFile(), 'utf8')) as string[] } catch { return [] }
}

export function setPendingModules (list: string[]): void {
  if (list.length) writeFileSync(modulesFile(), JSON.stringify(list))
  else rmSync(modulesFile(), { force: true })
}

export function cancelRestore (): void {
  if (restoreInProgress) throw new Error('另一个备份正在暂存')
  rmSync(stageDir(), { recursive: true, force: true })
  rmSync(sessionStage(), { recursive: true, force: true })
  rmSync(pendingFile(), { force: true })
}

export function pendingRestore (): BackupManifest | null {
  try { return JSON.parse(readFileSync(pendingFile(), 'utf8')) as BackupManifest } catch { return null }
}

export function listBackups() {
  try {
    return readdirSync(backupsDir()).filter((n) => n.endsWith('.zip') && n !== 'incoming.zip').map((name) => {
      const st = statSync(join(backupsDir(), name))
      return { name, bytes: st.size, at: st.mtimeMs }
    }).sort((a, b) => b.at - a.at)
  } catch (error) { return [] }
}

/** 上传和远端下载共用受保护的落盘及暂存流程。 */
export function stageReceivedBackup(buf, name = 'incoming.zip') {
  return withRestoreStage(async () => {
    if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_ZIP) throw new Error('备份文件大小无效')
    if (name !== 'incoming.zip' && !/^aurabot-(?:backup|config)-\d{8}-\d{4}\.zip$/u.test(name)) {
      throw new Error('备份文件名不对')
    }
    await mkdir(dataDir(), { recursive: true })
    const data = dataBoundary(storageRoot())
    checkPath(data, 'backups', { directory: true, create: true })
    const rel = 'backups/' + name
    const target = checkPath(data, rel)
    const temporary = 'backups/.receive-' + randomUUID() + '.tmp'
    const { file, key } = await openCheckedOutput(data, temporary)
    try {
      try {
        await file.writeFile(buf)
        await file.sync()
      } finally { await file.close() }
      const source = verifyFile(data, { rel: temporary, key })
      if (checkPath(data, rel).key !== target.key) throw unsafePath(rel)
      renameSync(source.path, target.path)
      const published = checkPath(data, rel)
      if (!published.info || !sameRenamedFile(source.info, published.info)) throw unsafePath(rel)
      return await stageBackup(published.path, { data, rel, key: published.key })
    } finally {
      try {
        if (checkPath(data, temporary).key === key) removeChecked(data, temporary)
      } catch { /* 身份变化时保留供核对。 */ }
    }
  })
}
