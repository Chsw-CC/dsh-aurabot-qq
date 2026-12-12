import { existsSync } from 'node:fs'
import { join, basename, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

function rows(dir, scope) {
  if (basename(dirname(dir)) === 'persona-data') {
    scope = basename(dir)
    dir = dirname(dirname(dir))
    if (basename(dir) === 'framework' && basename(dirname(dir)) === 'data')
      dir = dirname(dirname(dir))
  }
  const file = existsSync(join(dir, 'config', '.layout-v2'))
    ? join(dir, 'data', 'framework', 'database.sqlite')
    : join(dir, 'database.sqlite')
  if (!existsSync(file)) return []
  const connection = new DatabaseSync(file, { readOnly: true })
  try {
    if (!connection.prepare("SELECT 1 FROM sqlite_schema WHERE name='chat_journal'").get())
      return []
    const query =
      'SELECT payload FROM chat_journal' +
      (scope === undefined ? '' : ' WHERE scope=?') +
      ' ORDER BY at,id'
    return connection
      .prepare(query)
      .all(...(scope === undefined ? [] : [scope]))
      .map((row) => JSON.parse(row.payload))
  } finally {
    connection.close()
  }
}
export const rowsOf = (dir) => rows(dir)
export const rowsOfRoot = (dir) => rows(dir, '')
