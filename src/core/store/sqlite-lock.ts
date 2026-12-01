import { DatabaseSync } from 'node:sqlite'

// Configuration recovery runs before plugins load. Keep the same process lock
// across upgrades, even when a different application database driver is selected.
export function acquireConfigLock(path: string): DatabaseSync {
  const lock = new DatabaseSync(path)
  try {
    lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    return lock
  } catch (error) {
    lock.close()
    throw error
  }
}
