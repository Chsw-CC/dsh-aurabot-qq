import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'minato'
import { importLegacyTables } from '../../store/migrations/sqlite.ts'
import { beijingDayKey } from './day.ts'
import type { UsageRow, SessionCursor } from './usage.ts'

declare module 'minato' {
  interface Tables {
    usage_entry: Required<UsageRow>
    usage_cursor: { id: string; at: number; value: SessionCursor }
    usage_meta: { key: string; value: number }
  }
}
export const count = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0

function records(db: Database) {
  return {
    async put(row: UsageRow) {
      await db.upsert('usage_entry', [
        {
          id: row.id || randomUUID(),
          at: row.at,
          module: row.module || '',
          chat: row.chat || '',
          provider: row.provider || '',
          model: row.model || '',
          in: count(row.in),
          out: count(row.out),
          cached: count(row.cached),
          written: count(row.written),
          runs: count(row.runs) || 1,
          task: row.task || '',
        },
      ])
    },
    async module(id: string) {
      return (await db.get('usage_entry', { id }, ['module']))[0]?.module
    },
    async cursor(id: string) {
      return (await db.get('usage_cursor', { id }))[0]?.value
    },
    save: (id: string, value: SessionCursor) =>
      db.upsert('usage_cursor', [{ id, at: value.at, value }]),
  }
}
export async function openUsage(db: Database, dir: string) {
  db.extend(
    'usage_entry',
    {
      id: 'string',
      at: 'double',
      module: 'string',
      chat: 'text',
      provider: 'string',
      model: 'string',
      in: 'double',
      out: 'double',
      cached: 'double',
      written: 'double',
      runs: 'double',
      task: 'text',
    },
    { primary: 'id', indexes: ['at'] },
  )
  db.extend('usage_cursor', { id: 'string', at: 'double', value: 'json' }, { primary: 'id' })
  db.extend('usage_meta', { key: 'string', value: 'double' }, { primary: 'key' })
  await db.prepared()
  await importLegacyTables(db, join(dir, 'usage.sqlite'), 'llm-usage-v1', {
    entries: (row, tx) => records(tx).put({ ...row, in: row.input, out: row.output } as UsageRow),
    cursors: (row, tx) => records(tx).save(row.id, JSON.parse(row.value)),
    metadata: (row, tx) => tx.create('usage_meta', { key: row.key, value: row.value }),
  })
  await db.withTransaction(async (tx) => {
    const legacy = join(dir, 'usage.json')
    if (!(await tx.get('usage_meta', { key: 'imported-json' })).length && existsSync(legacy)) {
      const raw = JSON.parse(readFileSync(legacy, 'utf8'))
      for (const [day, group] of Object.entries(raw.days || {})) {
        const at = Date.parse(day + 'T00:00:01+08:00')
        if (!Number.isFinite(at) || beijingDayKey(at) !== day) continue
        if (Array.isArray(group)) {
          for (const row of group)
            if (row && Number.isSafeInteger(row.at)) await records(tx).put(row)
        } else if (group && typeof group === 'object') {
          for (const [module, sum] of Object.entries(group)) {
            if (!sum || typeof sum !== 'object') continue
            await records(tx).put({
              at,
              module,
              in: sum.in,
              out: sum.out,
              cached: sum.hit,
              runs: sum.calls,
              chat: '',
              provider: '',
              model: '',
            })
          }
        }
      }
      for (const [id, value] of Object.entries(raw.sessions || {}) as Array<
        [string, SessionCursor]
      >) {
        if (Number.isSafeInteger(value?.seq) && Number.isSafeInteger(value.at))
          await records(tx).save(id, value)
      }
      if (Number.isSafeInteger(raw.startedAt))
        await tx.upsert('usage_meta', [{ key: 'started', value: raw.startedAt }])
      await tx.create('usage_meta', { key: 'imported-json', value: 1 })
    }
    if (!(await tx.get('usage_meta', { key: 'started' })).length)
      await tx.create('usage_meta', { key: 'started', value: Date.now() })
  })
  let pruned = 0
  return {
    ...records(db),
    transaction: (fn: (store: ReturnType<typeof records>) => Promise<void>) =>
      db.withTransaction((tx) => fn(records(tx))),
    startedAt: (await db.get('usage_meta', { key: 'started' }))[0].value,
    rows: (a: number, b: number) => db.get('usage_entry', { at: { $gte: a, $lte: b } }),
    async first() {
      return (
        (await db.get('usage_entry', {}, { sort: { at: 'asc' }, limit: 1, fields: ['at'] }))[0]
          ?.at ?? null
      )
    },
    async prune(cut: number) {
      if (cut <= pruned) return
      await db.withTransaction(async (tx) => {
        await tx.remove('usage_entry', { at: { $lt: cut } })
        await tx.remove('usage_cursor', { at: { $lt: cut } })
      })
      pruned = cut
    },
  }
}
