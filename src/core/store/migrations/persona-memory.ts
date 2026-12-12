import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MemoryState } from '../../../types/memory.ts'

export const MEMORY_FILES = [
  'memory.sqlite',
  'memory.sqlite-wal',
  'memory.sqlite-shm',
  'memories.json',
  'memory-json-fallback.json',
]
export function validateMemory(value: any): asserts value is MemoryState {
  if (!value || !Array.isArray(value.items)) throw Error('记忆数据缺少 items')
  for (const items of [value.items, value.gists ?? []]) {
    if (!Array.isArray(items)) throw Error('无效的记忆集合')
    const ids = new Set<string>()
    for (const item of items) {
      if (typeof item?.id !== 'string' || !item.id || ids.has(item.id))
        throw Error('记忆 ID 缺失或重复')
      ids.add(item.id)
    }
  }
}

function readDatabase(db) {
  const meta: Map<string, any> = new Map(
    (db.prepare('SELECT key, json FROM meta').all() as any[]).map(
      (r) => [r.key, JSON.parse(r.json)] as [string, any],
    ),
  )
  const collections = meta.get('collections') || []
  const state: Record<string, any> = Object.fromEntries(
    (db.prepare('SELECT key, json FROM kv ORDER BY rowid').all() as any[]).map((r) => [
      r.key,
      JSON.parse(r.json),
    ]),
  )
  for (const table of ['items', 'gists']) {
    const ranks: Map<string, number> = new Map(
      (meta.get(`${table}:order`) || []).map((id, i) => [id, i] as [string, number]),
    )
    const items = (db.prepare(`SELECT id, json FROM ${table}`).all() as any[])
      .sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity))
      .map((r) => JSON.parse(r.json))
    if (collections.includes(table) || items.length) state[table] = items
  }
  return state
}

// 引导读取档案与事实，避免反序列化关联索引、短期记忆和每日梗概。
function readOnboardingRows(db): MemoryState {
  const state: MemoryState = { items: [], gists: [] }
  for (const row of db
    .prepare("SELECT key, json FROM kv WHERE key IN ('profiles','chats','insights','insightNames','relations','styles')")
    .iterate())
    state[row.key] = JSON.parse(row.json)
  for (const row of db
    .prepare('SELECT json FROM items ORDER BY rowid')
    .iterate())
    state.items.push(JSON.parse(row.json))
  for (const row of db
    .prepare("SELECT json FROM gists WHERE json_extract(json,'$.level') = 2")
    .iterate())
    state.gists.push(JSON.parse(row.json))
  return state
}

export async function readLegacyMemory(
  dir: string,
  onboarding = false,
): Promise<MemoryState | undefined> {
  const json = join(dir, 'memories.json'),
    file = join(dir, 'memory.sqlite')
  let value: unknown
  if (!existsSync(file) || existsSync(join(dir, 'memory-json-fallback.json'))) {
    if (!existsSync(json)) {
      if (existsSync(file)) throw Error('旧记忆标记为 JSON 回退，但找不到 memories.json')
      return
    }
    value = JSON.parse(readFileSync(json, 'utf8').replace(/^\uFEFF/, ''))
  } else {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      db.exec('BEGIN')
      if (Number(db.prepare('PRAGMA user_version').get()?.user_version) > 1)
        throw Error('旧记忆数据库版本过高')
      value = onboarding ? readOnboardingRows(db) : readDatabase(db)
    } finally {
      db.close()
    }
  }
  validateMemory(value)
  return value
}
