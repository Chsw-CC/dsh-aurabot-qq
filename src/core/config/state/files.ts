import { DatabaseSync } from 'node:sqlite'
import {
  existsSync,
  lstatSync,
  realpathSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, isAbsolute, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { sectionsByPlugin } from '../plugin-sections.ts'
import { layoutPath, storageRoot } from '../../store/layout.ts'

type Parts = Record<string, any>
function regularFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('配置路径不是独立文件：' + path)
}
function parse(path: string) {
  regularFile(path)
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}
function migrateLocalPath(_key: string, value: unknown) {
  if (typeof value !== 'string' || !isAbsolute(value)) return value
  const path = relative(storageRoot(), value)
  if (isAbsolute(path)) return value
  const rel = path.split(sep)
  if (
    !rel[0] ||
    rel[0] === '..' ||
    isAbsolute(rel[0]) ||
    ['logs', 'config', 'mappings', 'data'].includes(rel[0])
  )
    return value
  return join(storageRoot(), layoutPath(rel.join('/')))
}
function atomic(path: string, value: any) {
  const temp = path + '.tmp-' + randomUUID()
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx', flush: true })
  renameSync(temp, path)
}
function split(cfg: Parts): Parts {
  const { ext = {}, modules = {}, ...global } = cfg
  const parts: Parts = Object.create(null)
  parts.global = global
  for (const id of new Set([
    ...Object.keys(ext),
    ...Object.keys(modules),
    ...Object.keys(sectionsByPlugin),
  ])) {
    const sections: Parts = {}
    for (const key of sectionsByPlugin[id] || [])
      if (Object.hasOwn(global, key)) {
        sections[key] = global[key]
        delete global[key]
      }
    if (Object.keys(sections).length || Object.hasOwn(ext, id) || Object.hasOwn(modules, id))
      parts['plugin-' + encodeURIComponent(id)] = {
        id,
        ...(Object.hasOwn(modules, id) && { state: modules[id] }),
        ...(Object.hasOwn(ext, id) && { settings: ext[id] }),
        sections,
      }
  }
  return parts
}
function combine(parts: Parts) {
  const cfg = { ...parts.global, ext: Object.create(null), modules: Object.create(null) }
  for (const [key, part] of Object.entries(parts)) {
    if (key === 'global') continue
    if (key !== 'plugin-' + encodeURIComponent(part.id)) throw Error('插件配置名称不一致：' + key)
    Object.assign(cfg, part.sections)
    if (part.settings !== undefined) cfg.ext[part.id] = part.settings
    if (part.state !== undefined) cfg.modules[part.id] = part.state
  }
  return cfg
}
function transaction<T>(operation: (dir: string, apply: (changes: Parts) => void) => T): T {
  const dir = join(storageRoot(), 'config')
  mkdirSync(dir, { recursive: true })
  if (relative(dir, realpathSync.native(dir))) throw Error('配置目录不能是链接')
  regularFile(join(dir, '.lock.sqlite'))
  const lock = new DatabaseSync(join(dir, '.lock.sqlite'))
  const journal = join(dir, '.pending.json')
  function replay(changes: Parts) {
    for (const [name, value] of Object.entries(changes)) {
      if (name !== 'global' && !/^plugin-[\w.%@-]+$/.test(name)) throw Error('无效的配置文件名')
      const path = join(dir, name + '.json')
      if (value === null) {
        if (existsSync(path)) unlinkSync(path)
      } else atomic(path, value)
    }
    unlinkSync(journal)
  }
  try {
    lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    if (existsSync(journal)) replay(parse(journal))
    const apply = (changes: Parts) => {
      if (Object.keys(changes).length) {
        atomic(journal, changes)
        replay(changes)
      }
    }
    return operation(dir, apply)
  } finally {
    lock.close()
  }
}
function readParts(dir: string): Parts {
  const parts: Parts = Object.create(null)
  for (const file of readdirSync(dir))
    if (file === 'global.json' || (file.startsWith('plugin-') && file.endsWith('.json')))
      parts[file.slice(0, -5)] = parse(join(dir, file))
  return parts
}
function delta(old: Parts, next: Parts) {
  const changes = Object.create(null)
  for (const key of new Set([...Object.keys(old), ...Object.keys(next)])) {
    if (!isDeepStrictEqual(old[key], next[key])) changes[key] = next[key] ?? null
  }
  return changes
}
export function readSettings() {
  return transaction((dir, apply) => {
    let parts = readParts(dir)
    const legacy = join(dir, 'import.json')
    if (existsSync(legacy)) {
      const next = split(JSON.parse(JSON.stringify(parse(legacy)), migrateLocalPath))
      apply(delta(parts, next))
      unlinkSync(legacy)
      parts = next
    }
    return combine(parts)
  })
}
function mergeChanges(previous: any, desired: any, stored: any, observed: any): any {
  if (isDeepStrictEqual(previous, desired)) return stored
  if (isDeepStrictEqual(stored, desired) || isDeepStrictEqual(stored, observed)) return desired
  const record = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (record(stored) && record(desired) && record(previous)) {
    const result = { ...stored }
    for (const field of new Set([...Object.keys(previous), ...Object.keys(desired)])) {
      const merged = mergeChanges(previous[field], desired[field], stored[field], observed?.[field])
      if (merged === undefined) delete result[field]
      else result[field] = merged
    }
    return result
  }
  throw Error('配置已被其他进程修改，请刷新后再保存')
}

export function writeSettings(next: Parts, previous: Parts, observed: Parts = previous) {
  const target = split(JSON.parse(JSON.stringify(next)))
  const baseline = split(JSON.parse(JSON.stringify(previous)))
  const expected = observed === previous ? baseline : split(observed)
  return transaction((dir, apply) => {
    const stored = readParts(dir)
    if (!Object.hasOwn(stored, 'global')) {
      apply(delta(stored, target))
      return combine(target)
    }
    const changes: Parts = Object.create(null)
    for (const key of Object.keys(delta(baseline, target))) {
      const value = mergeChanges(baseline[key], target[key], stored[key], expected[key])
      if (isDeepStrictEqual(stored[key], value)) continue
      changes[key] = value ?? null
      if (value === undefined) delete stored[key]
      else stored[key] = value
    }
    apply(changes)
    return combine(stored)
  })
}
