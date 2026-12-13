import { DatabaseSync } from 'node:sqlite';
export function acquireConfigLock(path) {
    const lock = new DatabaseSync(path);
    try {
        lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
        return lock;
    }
    catch (error) {
        lock.close();
        throw error;
    }
}
