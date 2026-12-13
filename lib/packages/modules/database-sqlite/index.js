import { DatabaseSync } from 'node:sqlite';
import { dataDir } from "../../../src/core/store/index.js";
export const name = 'database-sqlite';
export const botScoped = false;
export const usage = '启用后按控制台提示确认切换驱动。迁移完成后，插件的数据会保存在本机 SQLite 数据库中。';
export const description = '将插件数据保存在本机 SQLite 文件中。切换存储驱动时迁移并校验当前数据。';
export const kind = 'service';
export const openDatabaseBackend = () => ({ path: dataDir('database.sqlite') });
export function apply(ctx) {
    const { path } = openDatabaseBackend();
    ctx.provide('database-backend', { path });
    return {
        testService() {
            const connection = new DatabaseSync(path);
            try {
                connection.prepare('SELECT count(*) FROM sqlite_schema').get();
            }
            finally {
                connection.close();
            }
            return { ok: true, message: 'SQLite 数据库可打开并查询' };
        },
    };
}
