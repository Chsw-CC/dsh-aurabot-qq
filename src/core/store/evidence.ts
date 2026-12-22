import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'minato'
import { importLegacyTables } from './migrations/sqlite.ts'

export interface Evidence {
  personaId?: string
  personaName?: string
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

export async function openEvidenceStore(
  db: Database,
  directory: string,
  legacyPersonas?: () => string[],
  currentSelfId?: () => string | undefined,
  namespaceOf?: (selfId: string) => string,
) {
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
      personaId: 'string',
      personaName: 'string',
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
  function journalFile(scope: string, room: string) {
    const hash = createHash('sha256')
      .update(scope + '\0' + room)
      .digest('hex')
    return join(directory, hash + '.jsonl')
  }
  // 冻结命名空间创建时的登录身份：迁移事务内不再重读当前身份，
  // 避免登录中途切换把新登录的行写进旧登录的摘要命名空间。
  const frozenSelfId = currentSelfId ? currentSelfId() : undefined
  async function migrate(scope: string, room: string) {
    const key = { scope, room }
    if ((await db.get('chat_imported_room', key)).length) return
    // 迁移期间登录已切换：中止且不写 imported 标记，之后可按正确身份重迁
    if (/^account:[0-9a-f]{64}$/.test(scope) && currentSelfId && frozenSelfId != null &&
        currentSelfId() !== frozenSelfId) return
    // 目标命名空间必须等于冻结身份对应的命名空间；不符即中止（不写 imported 标记），
    // 避免登录窗口期切换把旧身份的私聊行写进新身份的命名空间。
    if (/^account:[0-9a-f]{64}$/.test(scope) && namespaceOf && frozenSelfId != null &&
        namespaceOf(frozenSelfId) !== scope) return
    const account = scope.startsWith('account:') && legacyPersonas
    if (account) {

      for (const id of new Set(legacyPersonas()))
        if (id && !id.includes(':') && existsSync(journalFile(id, room))) await migrate(id, room)
    }
    await db.withTransaction(async (tx) => {
      if ((await tx.get('chat_imported_room', key)).length) return
      const journal = journalFile(scope, room)
      if (existsSync(journal)) {
        const lines = readFileSync(journal, 'utf8').split('\n')
        for (const [i, line] of lines.entries()) {
          if (!line.trim()) continue
          try {
            if (!(await append(tx, key, legacyEvidence(line)))) throw Error('Duplicate evidence ID')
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
      if (account) {
        const self = scope.slice('account:'.length)
        // beta.63 起命名空间是 account:<sha256 摘要>，摘要不能当 selfId 用；
        // 旧命名空间是 account:<selfId> 或 instance:<json>。房间键已固定 platform/botId，
        // 同房间旧命名空间的行都属于本实例，要并入新命名空间而不是跳过。
        const hashed = /^[0-9a-f]{64}$/.test(self)
        // 摘要命名空间下只并入确认属于当前登录的旧 account: 行；登录切换后
        // 身份不符的旧行一律不迁移，避免把旧登录的私聊资料带进新登录提示词。
        const currentSelf = hashed ? frozenSelfId : undefined
        const rows = await tx.get('chat_evidence', { room }, { sort: { at: 'asc', seq: 'asc' } })
        const old = rows.filter((row) => {
          if (!row.scope.startsWith('account:')) return true
          const legacySelf = row.scope.slice('account:'.length)
          if (!hashed || /^[0-9a-f]{64}$/.test(legacySelf)) return false
          return currentSelf != null && legacySelf === currentSelf
        })

        const blocked = new Set<string>(
          hashed
            ? []
            : old
                .filter((row) => row.role === 'assistant' && row.speakerId && row.speakerId !== self)
                .map((row) => row.scope),
        )
        // 新摘要命名空间只按本命名空间去重；其它人格的新命名空间各自迁移，互不吞并行。
        const ids = new Set(
          rows
            .filter((row) => row.scope === scope || (!hashed && row.scope.startsWith('account:')))
            .map((row) => row.id),
        )
        let seq = await length(tx, key)
        for (const row of old) {
          if (blocked.has(row.scope) || ids.has(row.id)) continue
          ids.add(row.id)
          await tx.create('chat_evidence', {
            ...row,
            ...key,
            seq: ++seq,
            personaId: row.personaId || row.scope,
          })
        }
      }
      await tx.create('chat_imported_room', key)
    })
  }
  return {
    migrate,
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
        {
          sort: { seq: 'asc' },
          fields: [
            'id',
            'role',
            'text',
            'speakerId',
            'at',
            'contextAt',
            'personaId',
            'personaName',
          ],
        },
      ),
  }
}
