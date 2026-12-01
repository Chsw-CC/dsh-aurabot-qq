import type { Database } from 'minato'

/** Prepare tables once per service instance, including after a live provider switch. */
export function bindDatabaseStore<T>(database: () => Database | null | undefined, open: (db: Database) => Promise<T>) {
  const stores = new WeakMap<Database, Promise<T>>()
  return () => {
    const db = database()
    if (!db) return undefined
    let store = stores.get(db)
    if (!store) {
      store = open(db).catch(error => { stores.delete(db); throw error })
      stores.set(db, store)
    }
    return store
  }
}
