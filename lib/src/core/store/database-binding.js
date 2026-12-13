export function bindDatabaseStore(database, open) {
    const stores = new WeakMap();
    return () => {
        const db = database();
        if (!db)
            return undefined;
        let store = stores.get(db);
        if (!store) {
            store = open(db).catch((error) => {
                stores.delete(db);
                throw error;
            });
            stores.set(db, store);
        }
        return store;
    };
}
