import type { Database } from 'minato'
import type { MessageQuote } from '../../types/core/session.ts'
import { importLegacyTables } from './migrations/sqlite.ts'

interface QuoteRow {
  room: string
  id: string
  author: string
  content: string
  created: number
  incomplete: boolean
  deleted: number | null
}
declare module 'minato' {
  interface Tables {
    quote_message: QuoteRow
  }
}

export async function openQuoteIndex(db: Database, file: string) {
  db.extend(
    'quote_message',
    {
      room: 'string',
      id: 'string',
      author: 'string',
      content: 'text',
      created: 'double',
      incomplete: { type: 'boolean', initial: false },
      deleted: { type: 'double', nullable: true, initial: null },
    },
    { primary: ['room', 'id'] },
  )
  await db.prepared()
  await importLegacyTables(db, file, 'quote-index-v1', {
    messages: (row, tx) => tx.create('quote_message', { ...row, created: row.created ?? 0 }),
  })
  return {
    async record(room: string, id: string, userId: string, content: string, at: number, incomplete = false) {
      let visible = true
      await db.withTransaction(async (tx) => {
        const [row] = await tx.get('quote_message', { room, id }, ['deleted'])
        if (row) visible = row.deleted == null
        else
          await tx.create('quote_message', {
            room,
            id,
            author: userId,
            content: content.slice(0, 8192),
            created: at,
            incomplete: incomplete || content.length > 8192,
            deleted: null,
          })
      })
      return visible
    },
    async get(room: string, channelId: string, id: string): Promise<MessageQuote | undefined> {
      const [row] = await db.get('quote_message', { room, id })
      if (!row) return
      return row.deleted == null
        ? {
            id,
            channelId,
            userId: row.author,
            content: row.content,
            createdAt: row.created,
            ...(row.incomplete && { incomplete: true }),
          }
        : { id, channelId, deletedAt: row.deleted }
    },
    async recall(room: string, id: string, at: number) {
      await db.withTransaction(async (tx) => {
        const [row] = await tx.get('quote_message', { room, id })
        if (!row) await tx.create('quote_message', { room, id, deleted: at })
        else if (row.deleted == null) await tx.set('quote_message', { room, id }, { deleted: at })
      })
    },
  }
}
