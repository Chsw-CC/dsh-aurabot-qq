import { dataDir } from '../../../src/core/store/index.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = 'SQLite 数据库'
export const description = '将插件数据保存在本机 SQLite 文件中。切换存储驱动后可在这里切回原数据。'
export const kind = 'service'
export function apply(ctx: PluginContext) {
  ctx.provide('database-backend', { path: dataDir('database.sqlite') })
}
