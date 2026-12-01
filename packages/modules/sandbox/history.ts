import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SandboxMessage } from './protocol.ts'

export const PAGE_SIZE = 100
type Channel = { id: string; name: string; type: number; directUser?: string }
type User = { id: string; name: string }

export function openHistory(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, channel TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel, seq);
    CREATE TABLE IF NOT EXISTS channels (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS message_assets (message TEXT NOT NULL, asset TEXT NOT NULL, PRIMARY KEY(message, asset));
    CREATE INDEX IF NOT EXISTS message_assets_asset ON message_assets(asset);
    CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, mime TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL);
  `)
  const decode = (row): SandboxMessage => JSON.parse(row.body)
  const save = db.prepare('INSERT INTO messages(id,channel,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
  const get = db.prepare('SELECT body FROM messages WHERE channel=? AND id=?')
  const saveChannel = db.prepare('INSERT OR REPLACE INTO channels VALUES(?,?)')
  const saveUser = db.prepare('INSERT OR REPLACE INTO users VALUES(?,?)')
  const putAsset = db.prepare('INSERT INTO assets VALUES(?,?,?,?)')
  const prefix = '/_sandbox/assets/'
  const attachments = db.prepare('SELECT asset FROM message_assets WHERE message=?')
  const unlink = db.prepare('DELETE FROM message_assets WHERE message=?')
  const link = db.prepare('INSERT OR IGNORE INTO message_assets(message,asset) VALUES (?,?)')
  const collect = db.prepare('DELETE FROM assets WHERE id=? AND NOT EXISTS (SELECT 1 FROM message_assets WHERE asset=?)')
  function write(id: string, message?: SandboxMessage) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const previous = attachments.all(id)
      unlink.run(id)
      if (message) {
        save.run(id, message.channelId, JSON.stringify(message))
        if (message.direction === 'out' || message.rich) {
          for (const match of message.content.matchAll(/\bsrc="\/_sandbox\/assets\/([\w-]+)"/g)) link.run(id, match[1])
        }
      } else db.prepare('DELETE FROM messages WHERE id=?').run(id)
      for (const row of previous) collect.run(row.asset, row.asset)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  function slice(limit: number, cursor: string, channel: string, after: boolean) {
    const where = [], params: Array<string | number> = []
    if (channel) { where.push('channel=?'); params.push(channel) }
    if (cursor) {
      where.push('seq ' + (after ? '>' : '<') + ' (SELECT seq FROM messages WHERE id=?' + (channel ? ' AND channel=?' : '') + ')')
      params.push(cursor)
      if (channel) params.push(channel)
    }
    const sql = 'SELECT body FROM messages' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY seq ' + (after ? 'ASC' : 'DESC') + ' LIMIT ?'
    const rows = db.prepare(sql).all(...params, limit + 1)
    const messages = rows.slice(0, limit).map(decode)
    if (!after) messages.reverse()
    return { messages, more: rows.length > limit }
  }
  return {
    save: (m: SandboxMessage) => write(m.id, m),
    get(channel: string, id: string) {
      const row = get.get(channel, id)
      return row && decode(row)
    },
    remove: (id: string) => write(id),
    page(limit: number, before = '', channel = '') {
      const { messages, more } = slice(limit, before, channel, false)
      return { messages, hasEarlier: more }
    },
    messageList(channel: string, limit: number, cursor: string, direction: string, order: string) {
      const after = direction === 'after'
      if ((after || direction === 'around') && !cursor) throw Error('此查询方向需要消息游标')
      let data: SandboxMessage[]
      if (direction === 'around') {
        const center = db.prepare('SELECT body FROM messages WHERE channel=? AND id=?').get(channel, cursor)
        if (!center) return { data: [] }
        const older = slice(Math.floor((limit - 1) / 2), cursor, channel, false).messages
        data = [...older, decode(center), ...slice(limit - 1 - older.length, cursor, channel, true).messages]
      } else {
        data = slice(limit, cursor, channel, after).messages
      }
      const first = data[0]?.id, last = data.at(-1)?.id
      const older = first && slice(1, first, channel, false).messages.length ? first : undefined
      const newer = last && slice(1, last, channel, true).messages.length ? last : undefined
      return { data: order === 'desc' ? data.reverse() : data, prev: older, next: newer }
    },
    channels: () => db.prepare('SELECT body FROM channels').all().map(row => JSON.parse(String(row.body)) as Channel),
    users: () => db.prepare('SELECT body FROM users').all().map(row => JSON.parse(String(row.body)) as User),
    saveChannel: (channel: Channel) => saveChannel.run(channel.id, JSON.stringify(channel)),
    saveUser: (user: User) => saveUser.run(user.id, JSON.stringify(user)),
    putAsset(bytes: Buffer, mime: string, name: string) {
      const id = randomUUID()
      putAsset.run(id, mime, name, bytes)
      return prefix + id
    },
    asset(path: string) {
      return db.prepare('SELECT name,mime,length(bytes) AS size FROM assets WHERE id=?').get(path.slice(prefix.length)) as
        { name: string; mime: string; size: number } | undefined
    },
    bytes(path: string, start: number, count: number) {
      return db.prepare('SELECT substr(bytes,?,?) AS chunk FROM assets WHERE id=?').get(start + 1, count, path.slice(prefix.length))?.chunk as Uint8Array
    },
    close: () => db.close(),
  }
}
