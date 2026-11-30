import { DatabaseSync } from 'node:sqlite'
import { dataDir } from '../../../src/core/store/index.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = 'database-sqlite'
export const description = '将插件数据保存在本机 SQLite 文件中。切换存储驱动后可在这里切回原数据。'
export const kind = 'service'
export function apply(ctx: PluginContext) {
  const path = dataDir('database.sqlite')
  ctx.provide('database-backend', { path })
  return { testService() {
    const connection = new DatabaseSync(path)
    try { connection.prepare('SELECT count(*) FROM sqlite_schema').get() }
    finally { connection.close() }
    return { ok:true, message:'SQLite 数据库可打开并查询' }
  } }
}
