import { DatabaseSync } from 'node:sqlite'

export function acquireStoreLock(path: string, timeout = 5000): DatabaseSync {
  const lock = new DatabaseSync(path)
  try {
    lock.exec('PRAGMA busy_timeout=' + Math.trunc(timeout) + '; BEGIN IMMEDIATE')
    return lock
  } catch (error) {
    lock.close()
    throw error
  }
}
