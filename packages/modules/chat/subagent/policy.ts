import { lstatSync, realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fullHost, permits } from '../../../../src/core/config/permissions.ts'
import { groupOwnerTools, isOwner } from '../../../../src/chat/policy/rules/access.ts'
import { roomOf } from '../../../../src/core/bot/room.ts'
import { sessionKey } from '../context/context.ts'

// Both the advertised list and the dispatch hook use this predicate. Deferred tools
// and calls remembered from an older turn must obey the same policy.
export function mainTool(name: string) {
  return name.startsWith('aura-tool-') &&
    !/^aura-tool-(?:device_control|autotelic_run_python|autotelic_write_module|edit_local_text|import_workspace_file|browser_.+)$/.test(name)
}

export function access(cfg, chatId: string, user: string, rank: number) {
  const room = roomOf(chatId)
  if (!room || !cfg.enabled || !permits(cfg, rank, 'chat') ||
      !permits(cfg, rank, 'tools') || (room.kind === 'private' && cfg.ownerLevel === 'chat' &&
        isOwner(cfg, user, { chatId }))) return
  const mode = groupOwnerTools(cfg, { kind: 'group', groupId: room.id })
  const owner = rank === 5 && isOwner(cfg, user, { chatId })
  const admin = rank === 4 && cfg.delegateAdminHost === true &&
    (['localRead', 'localSend', 'localWrite', 'web'] as const).every(k => permits(cfg, rank, k))
  const allowed = room.kind === 'private' ? cfg.ownerLevel === 'full' : mode !== 'off'
  if (allowed && fullHost(cfg) && (owner || admin)) return 'host'
  if (cfg.files?.enabled && permits(cfg, rank, 'outputs')) return 'workspace'
}

type Guard = { chatId: string; allow: (name: string, args?: Record<string, unknown>) => boolean; prepare: (agent: any) => boolean }
const children = new Map<string, Guard>()
export const childGuard = (id: string) => children.get(sessionKey(id))
export function guardChild(id: string, guard: Guard) {
  const key = sessionKey(id)
  children.set(key, guard)
  return () => {
    if (children.get(key) === guard) children.delete(key)
  }
}

// Once an open collaboration has influenced a worker, the restriction lasts
// for that worker and any continuation: the text is still in its context.
export const scopedFileTools = ['read', 'read_image', 'write', 'edit']
export function scopedFileAllowed(root: string, name: string, args: Record<string, unknown>) {
  if (!root || !scopedFileTools.includes(name) || !args) return false
  const raw = args.file_path ?? args.path
  if (typeof raw !== 'string' || !raw || (args.file_path != null && args.path != null && args.file_path !== args.path)) return false
  // Only plain files in the job's own output directory. Reject aliases,
  // alternate streams, links and traversal before passing a path to DSH.
  const leaf = basename(raw)
  if (!/^[\p{L}\p{N}_ -][\p{L}\p{N}_ .-]{0,159}$/u.test(leaf) || /[. ]$/.test(leaf) ||
      /^(con|prn|aux|nul|com\d|lpt\d) *(\.|$)/i.test(leaf)) return false
  const file = join(root, leaf)
  if (raw !== leaf && raw !== file) return false
  try {
    if (realpathSync(root) !== root) return false
    const info = lstatSync(file, { throwIfNoEntry: false })
    return info ? info.isFile() && info.nlink === 1 && realpathSync(file) === file : name === 'write'
  } catch { return false }
}

export const workerTool = (name: string) =>
  /^(?:pwsh|bash|read|read_image|write|edit|apply_patch|glob|grep|list_directory|list_files|search_files|web_search|web_fetch|aura-tool-browser_\w+)$/.test(name)
