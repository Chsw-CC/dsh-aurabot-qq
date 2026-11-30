import { isDeepStrictEqual } from 'node:util'

import type { TableData } from '../../../src/types/plugin/database.ts'
export type { TableData, RecordBackend, NativeBackend } from '../../../src/types/plugin/database.ts'

export const primary = ['platform', 'botId', 'kind', 'id']
export const identityFields = {
  platform: 'string',
  botId: 'string',
  kind: 'string',
  id: 'string',
  name: 'string',
  nickname: 'string',
  auth: 'integer',
  seen: 'double',
} as const
export const isIdentity = (table: string) => table === 'user' || table === 'channel'
export const keyOf = (row: any, keys: string | string[]) =>
  JSON.stringify(
    [keys].flat().map((k) => row[k]),
    (_k, v) => (typeof v === 'bigint' ? String(v) : v),
  )

// Only non-JSON types carry a tag. Escape a literal object containing our reserved key.
export function pack(value: any): any {
  if (typeof value === 'bigint') return { $aura: ['integer', String(value)] }
  if (value instanceof Date) return { $aura: ['date', value.getTime()] }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    return {
      $aura: [
        'bytes',
        Buffer.from(
          value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
        ).toString('base64'),
      ],
    }
  if (Array.isArray(value)) return value.map(pack)
  if (!value || typeof value !== 'object') return value
  const pairs = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, pack(v)])
  return Object.hasOwn(value, '$aura') ? { $aura: ['object', pairs] } : Object.fromEntries(pairs)
}
export function unpack(value: any): any {
  if (Array.isArray(value)) return value.map(unpack)
  if (!value || typeof value !== 'object') return value
  if (Object.hasOwn(value, '$aura')) {
    const [type, data] = value.$aura
    if (type === 'date') return new Date(data)
    if (type === 'integer') return BigInt(data)
    if (type === 'bytes') return Uint8Array.from(Buffer.from(data, 'base64')).buffer
    if (type === 'object') return Object.fromEntries(data.map(([k, v]) => [k, unpack(v)]))
    throw Error('无法识别数据库值类型')
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unpack(v)]))
}
export function describe(name: string, model: any): TableData {
  const fields = Object.fromEntries(
    Object.entries(model.availableFields()).map(([k, v]: [string, any]) => [
      k,
      pack({
        type: v.deftype || v.type.type,
        nullable: v.nullable,
        initial: v.initial,
        length: v.length,
        precision: v.precision,
        scale: v.scale,
      }),
    ]),
  )
  return {
    name,
    fields,
    config: pack({
      primary: model.primary,
      autoInc: model.autoInc,
      unique: model.unique,
      indexes: model.indexes,
      foreign: model.foreign,
    }),
    sequence: 0,
    rows: [],
  }
}
export function verifyTables(expected: TableData[], actual: TableData[]) {
  const sorted = (tables: TableData[]) =>
    tables
      .map((t) => ({
        ...t,
        rows: [...t.rows].sort((a, b) =>
          keyOf(a, t.config.primary).localeCompare(keyOf(b, t.config.primary), 'en', {
            sensitivity: 'variant',
          }),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  if (!isDeepStrictEqual(sorted(expected), sorted(actual)))
    throw Error('目标库的结构或数据与原库不一致，已取消切换。')
}
