import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'minato'
import { importLegacyTables } from './migrations/sqlite.ts'

export interface Evidence {
  id: string
  role: 'user' | 'assistant'
  text: string
  speakerId: string
  at: number
  contextAt: number
}

function legacyEvidence(line: string): Evidence {
  const row = JSON.parse(line)
  if (
    !row ||
    typeof row.id !== 'string' ||
    !row.id ||
    typeof row.text !== 'string' ||
    !['user', 'assistant'].includes(row.role) ||
    !Number.isFinite(row.at) ||
    !Number.isFinite(row.contextAt ?? row.at)
  )
    throw Error('Invalid conversation evidence')
  return { ...row, speakerId: String(row.speakerId ?? ''), contextAt: row.contextAt ?? row.at }
}

type Address = { scope: string; room: string }
declare module 'minato' {
  interface Tables {
    chat_evidence: Address & Evidence & { seq: number }
    chat_imported_room: Address
  }
}

export async function openEvidenceStore(db: Database, directory: string) {
  db.extend(
    'chat_evidence',
    {
      scope: 'string',
      room: 'string',
      seq: 'unsigned',
      id: 'string',
      role: 'string',
      text: 'text',
      speakerId: 'string',
      at: 'double',
      contextAt: 'double',
    },
    { primary: ['scope', 'room', 'seq'], unique: [['scope', 'room', 'id']] },
  )
  db.extend(
    'chat_imported_room',
    { scope: 'string', room: 'string' },
    { primary: ['scope', 'room'] },
  )
  await db.prepared()
  await importLegacyTables(db, join(directory, 'evidence.db'), 'chat-evidence', {
    evidence: (row, tx) => tx.create('chat_evidence', row),
    imported_rooms: (row, tx) => tx.create('chat_imported_room', row),
  })
  async function length(tx: Database, key: Address) {
    const [last] = await tx.get('chat_evidence', key, {
      sort: { seq: 'desc' },
      limit: 1,
      fields: ['seq'],
    })
    return last?.seq ?? 0
  }
  async function append(tx: Database, key: Address, row: Evidence) {
    if ((await tx.get('chat_evidence', { ...key, id: row.id }, ['seq'])).length) return false
    await tx.create('chat_evidence', { ...row, ...key, seq: 1 + (await length(tx, key)) })
    return true
  }
  return {
    async migrate(scope: string, room: string) {
      const key = { scope, room }
      if ((await db.get('chat_imported_room', key)).length) return
      await db.withTransaction(async (tx) => {
        if ((await tx.get('chat_imported_room', key)).length) return
        const hash = createHash('sha256')
          .update(scope + '\0' + room)
          .digest('hex')
        const journal = join(directory, hash + '.jsonl')
        if (existsSync(journal)) {
          const lines = readFileSync(journal, 'utf8').split('\n')
          for (const [i, line] of lines.entries()) {
            if (!line.trim()) continue
            try {
              if (!(await append(tx, key, legacyEvidence(line))))
                throw Error('Duplicate evidence ID')
            } catch (cause) {
              const reason =
                cause instanceof SyntaxError && i === lines.length - 1
                  ? 'incomplete tail'
                  : 'corrupt record'
              throw Error(`Conversation journal ${reason} at line ${i + 1}; preserving source`, {
                cause,
              })
            }
          }
        }
        await tx.create('chat_imported_room', key)
      })
    },
    async append(scope: string, room: string, row: Evidence) {
      let inserted = false
      await db.withTransaction(async (tx) => {
        inserted = await append(tx, { scope, room }, row)
      })
      return inserted
    },
    length: (scope: string, room: string) => length(db, { scope, room }),
    range: (scope: string, room: string, after: number, through: number) =>
      db.get(
        'chat_evidence',
        { scope, room, seq: { $gt: after, $lte: through } },
        { sort: { seq: 'asc' }, fields: ['id', 'role', 'text', 'speakerId', 'at', 'contextAt'] },
      ),
  }
}
