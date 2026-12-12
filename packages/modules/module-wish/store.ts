import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isBuiltinPluginId } from '../../../src/core/store/plugin-package.ts'

export type WishStatus = 'pending' | 'approved' | 'rejected' | 'failed'
export type WishRequester = 'ai' | 'owner'

export interface WishRecord {
  id: string
  title: string
  description: string
  scriptId: string
  code: string
  requestedBy: WishRequester
  status: WishStatus
  createdAt: string
  updatedAt: string
  approvedAt?: string
  installedFile?: string
  rejectReason?: string
  error?: string
  proposedTurnKey?: string
}

export interface WishStoreData {
  version: number
  items: WishRecord[]
}

export const SCRIPT_ID_RE = /^[a-z][a-z0-9-]{1,39}$/
export const RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
export const MAX_SCRIPT_BYTES = 256 * 1024

const EXPORT_APPLY_RE =
  /\bexport\s+(?:async\s+)?function\s+apply\b|\bexport\s+(?:const|let|var)\s+apply\b|\bexport\s*\{[^}]*\bapply\b[^}]*\}/
const PARENT_IMPORT_RE =
  /(?:\bfrom\s*['"]\.\.\/|\bimport\s*\(\s*['"]\.\.\/|\brequire\s*\(\s*['"]\.\.\/)/

export interface WishValidationResult {
  ok: boolean
  scriptId?: string
  code?: string
  message?: string
}

export function validateWishScript(scriptId: string, code: string): WishValidationResult {
  const cleanId = String(scriptId || '')
    .trim()
    .toLowerCase()
  if (!SCRIPT_ID_RE.test(cleanId) || RESERVED_NAME_RE.test(cleanId)) {
    return {
      ok: false,
      message: '脚本 ID 需为 2~40 位小写字母、数字和连字符（以字母开头，且不能是系统保留名）',
    }
  }
  if (isBuiltinPluginId(cleanId)) {
    return { ok: false, message: `脚本 ID「${cleanId}」与内置插件重名，请换一个自定义名称` }
  }
  const cleanCode = String(code || '')
  if (!cleanCode.trim()) {
    return { ok: false, message: '脚本代码不能为空' }
  }
  const bytes = Buffer.byteLength(cleanCode, 'utf8')
  if (bytes > MAX_SCRIPT_BYTES) {
    return { ok: false, message: `单文件脚本超过 ${Math.round(MAX_SCRIPT_BYTES / 1024)} KB 上限` }
  }
  if (!EXPORT_APPLY_RE.test(cleanCode)) {
    return {
      ok: false,
      message: '单文件脚本必须使用 ESM 具名导出 apply（例如 export function apply(ctx) {}）',
    }
  }
  if (PARENT_IMPORT_RE.test(cleanCode)) {
    return { ok: false, message: '单文件脚本不允许通过 ../ 导入 data/modules 之外的文件' }
  }
  return { ok: true, scriptId: cleanId, code: cleanCode }
}

function safeRead(file: string): WishStoreData {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const items = Array.isArray(raw?.items)
      ? raw.items.filter((row: unknown) => row && typeof row === 'object')
      : []
    return { version: 1, items }
  } catch {
    return { version: 1, items: [] }
  }
}

function atomicWrite(file: string, data: WishStoreData) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(tmp, file)
}

export function createWishStore(file: string) {
  let state: WishStoreData = safeRead(file)

  const save = () => atomicWrite(file, state)

  const list = (status?: string): WishRecord[] => {
    const items = [...state.items].sort(
      (a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt),
    )
    if (!status || status === 'all') return items
    return items.filter((item) => item.status === status)
  }

  const get = (id: string): WishRecord | undefined => state.items.find((item) => item.id === id)

  const findByIdOrScript = (idOrScript: string): WishRecord | undefined => {
    const key = String(idOrScript || '').trim()
    if (!key) return undefined
    return (
      state.items.find((item) => item.id === key) ||
      state.items.find((item) => item.scriptId === key)
    )
  }

  const propose = (input: {
    title: string
    description?: string
    scriptId: string
    code: string
    requestedBy?: WishRequester
    proposedTurnKey?: string
  }) => {
    const checked = validateWishScript(input.scriptId, input.code)
    if (!checked.ok || !checked.scriptId || !checked.code)
      throw new Error(checked.message || '脚本校验失败')
    const scriptId = checked.scriptId
    const code = checked.code
    const title = String(input.title || '').trim() || scriptId
    const description = String(input.description || '').trim()
    const now = new Date().toISOString()
    const existingPending = state.items.find(
      (item) =>
        item.scriptId === scriptId && (item.status === 'pending' || item.status === 'failed'),
    )
    if (existingPending) {
      existingPending.title = title
      existingPending.description = description
      existingPending.code = code
      existingPending.requestedBy = input.requestedBy || existingPending.requestedBy
      existingPending.status = 'pending'
      existingPending.error = ''
      existingPending.rejectReason = ''
      existingPending.updatedAt = now
      if (input.proposedTurnKey !== undefined)
        existingPending.proposedTurnKey = input.proposedTurnKey
      save()
      return { wish: { ...existingPending }, updated: true }
    }
    const wish: WishRecord = {
      id: 'wish-' + randomBytes(3).toString('hex'),
      title,
      description,
      scriptId,
      code,
      requestedBy: input.requestedBy === 'owner' ? 'owner' : 'ai',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      proposedTurnKey: input.proposedTurnKey || '',
    }
    state.items.unshift(wish)
    if (state.items.length > 200) state.items = state.items.slice(0, 200)
    save()
    return { wish: { ...wish }, updated: false }
  }

  const update = (
    id: string,
    patch: {
      title?: string
      description?: string
      scriptId?: string
      code?: string
      proposedTurnKey?: string
    },
  ) => {
    const item = get(id)
    if (!item) throw new Error('未找到对应的心愿单条目')
    const nextScriptId = patch.scriptId !== undefined ? patch.scriptId : item.scriptId
    const nextCode = patch.code !== undefined ? patch.code : item.code
    const checked = validateWishScript(nextScriptId, nextCode)
    if (!checked.ok || !checked.scriptId || !checked.code)
      throw new Error(checked.message || '脚本校验失败')
    item.scriptId = checked.scriptId
    item.code = checked.code
    if (patch.title !== undefined && String(patch.title).trim())
      item.title = String(patch.title).trim()
    if (patch.description !== undefined) item.description = String(patch.description).trim()
    if (patch.proposedTurnKey !== undefined) item.proposedTurnKey = patch.proposedTurnKey
    if (item.status === 'failed' || item.status === 'rejected') {
      item.status = 'pending'
      item.error = ''
      item.rejectReason = ''
    }
    item.updatedAt = new Date().toISOString()
    save()
    return { ...item }
  }

  const markApproved = (id: string, installedFile: string) => {
    const item = get(id)
    if (!item) return null
    const now = new Date().toISOString()
    item.status = 'approved'
    item.approvedAt = now
    item.updatedAt = now
    item.installedFile = installedFile
    item.error = ''
    item.rejectReason = ''
    save()
    return { ...item }
  }

  const markFailed = (id: string, error: string) => {
    const item = get(id)
    if (!item) return null
    item.status = 'failed'
    item.error = String(error || '加载失败')
    item.updatedAt = new Date().toISOString()
    save()
    return { ...item }
  }

  const reject = (id: string, reason = '') => {
    const item = get(id)
    if (!item) throw new Error('未找到对应的心愿单条目')
    item.status = 'rejected'
    item.rejectReason = String(reason || '').trim()
    item.updatedAt = new Date().toISOString()
    save()
    return { ...item }
  }

  const remove = (id: string) => {
    const before = state.items.length
    state.items = state.items.filter((item) => item.id !== id)
    if (state.items.length === before) return false
    save()
    return true
  }

  const stats = () => {
    const counts = { total: state.items.length, pending: 0, approved: 0, rejected: 0, failed: 0 }
    for (const item of state.items) {
      if (item.status in counts) counts[item.status]++
    }
    return counts
  }

  return {
    list,
    get,
    findByIdOrScript,
    propose,
    update,
    markApproved,
    markFailed,
    reject,
    remove,
    stats,
  }
}

export interface InstallScriptHooks {
  modulesDir: string
  sync?: () => Promise<void>
  status?: () => Array<{ id: string; error?: string; running?: boolean }>
  enableModule?: (id: string) => { restore: () => void }
}

export interface WishInstallResult {
  ok: boolean
  file?: string
  relativeFile?: string
  message?: string
}

export async function writeAndLoadWishScript(
  scriptId: string,
  code: string,
  hooks: InstallScriptHooks,
  options: { autoEnable?: boolean } = {},
): Promise<WishInstallResult> {
  const checked = validateWishScript(scriptId, code)
  if (!checked.ok || !checked.scriptId || !checked.code) {
    return { ok: false, message: checked.message || '脚本校验失败' }
  }
  const cleanId = checked.scriptId
  const cleanCode = checked.code
  const modulesDir = hooks.modulesDir
  mkdirSync(modulesDir, { recursive: true })
  const folderPath = join(modulesDir, cleanId)
  if (existsSync(folderPath)) {
    return {
      ok: false,
      message: `同名文件夹插件 data/modules/${cleanId}/ 已存在，请更换脚本 ID 或先移除原插件`,
    }
  }
  const target = join(modulesDir, `${cleanId}.js`)
  const hadExisting = existsSync(target)
  const tmp = join(modulesDir, `.wish-${cleanId}-${randomUUID()}.tmp`)
  const backup = join(modulesDir, `.wish-prev-${cleanId}-${randomUUID()}.bak`)
  let placed = false
  let restoreConfig: (() => void) | null = null
  try {
    writeFileSync(tmp, cleanCode, 'utf8')
    if (hadExisting) renameSync(target, backup)
    renameSync(tmp, target)
    placed = true
    if (options.autoEnable !== false && hooks.enableModule) {
      restoreConfig = hooks.enableModule(cleanId).restore
    }
    if (hooks.sync) {
      await hooks.sync()
    }
    if (hooks.status) {
      const rec = hooks.status().find((item) => item.id === cleanId)
      if (!rec) {
        throw new Error('宿主同步后未发现写入的脚本文件')
      }
      if (rec.error) {
        throw new Error(rec.error)
      }
    }
    if (existsSync(backup)) rmSync(backup, { force: true })
    return { ok: true, file: target, relativeFile: `data/modules/${cleanId}.js` }
  } catch (error) {
    if (existsSync(tmp)) rmSync(tmp, { force: true })
    if (placed && existsSync(target)) rmSync(target, { force: true })
    if (hadExisting && existsSync(backup)) renameSync(backup, target)
    try {
      restoreConfig?.()
    } catch {}
    if (hooks.sync) {
      await hooks.sync().catch(() => {})
    }
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
