import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { createHash } from 'node:crypto'
import type { DatabaseBackend } from './engine.ts'

type Statement = [string, SQLInputValue[]]
const identifier = (name: string) => '"' + name.replaceAll('"', '""') + '"'
export function* snapshot(db: DatabaseSync): Generator<Statement> {
  const objects = db.prepare("SELECT type,name,sql FROM main.sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name").all()
  for (const object of objects) {
    yield [String(object.sql), []]
    if (object.type !== 'table') continue
    const table = identifier(String(object.name))
    const stmt = db.prepare('SELECT * FROM main.' + table)
    stmt.setReadBigInts(true)
    for (const row of stmt.iterate()) {
      const values = Object.values(row)
      yield ['INSERT INTO ' + table + ' VALUES (' + values.map(() => '?').join(',') + ')', values]
    }
  }
  if (db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name='sqlite_sequence'").get()) {
    const query = db.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name')
    query.setReadBigInts(true)
    const rows = query.all()
    if (rows.length) yield ['DELETE FROM sqlite_sequence', []]
    for (const row of rows) {
      yield ['INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)', [row.name,row.seq]]
    }
  }
}

function digest(db: DatabaseSync) {
  const hash = createHash('sha256')
  for (const record of snapshot(db)) hash.update(JSON.stringify(record, (_, v) =>
    typeof v === 'bigint' ? { integer: String(v) } : v) + '\n')
  return hash.digest('hex')
}

export function migrateBackend(source: DatabaseSync, target: DatabaseBackend) {
  if (source.isTransaction) throw Error('有数据库事务正在执行，请稍后重试。')
  source.exec('BEGIN IMMEDIATE')
  try {
    const expected = digest(source)
    const verify = (db: DatabaseSync) => {
      if (digest(db) !== expected) throw Error('目标库的结构或数据与原库不一致，已取消切换。')
    }
    if (target.path === ':memory:') {
      if (!target.replaceSnapshot) throw Error('请先更新目标数据库插件以支持迁移。')
      target.replaceSnapshot(snapshot(source), restore => {
        const check = new DatabaseSync(':memory:')
        try { restore((sql, args) => check.prepare(sql).run(...args)); verify(check) }
        finally { check.close() }
      })
    } else {
      const dest = new DatabaseSync(target.path)
      try {
        dest.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE')
        for (const row of dest.prepare("SELECT type,name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY CASE type WHEN 'table' THEN 1 ELSE 0 END").all()) {
          if (['table','view','trigger','index'].includes(String(row.type))) dest.exec('DROP ' + row.type + ' IF EXISTS ' + identifier(String(row.name)))
        }
        for (const [sql,args] of snapshot(source)) dest.prepare(sql).run(...args)
        verify(dest)
        dest.exec('COMMIT')
      } finally { dest.close() }
    }
  } finally { source.exec('ROLLBACK') }
}
