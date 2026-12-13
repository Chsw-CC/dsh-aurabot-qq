import type { Database } from 'minato';
export declare function bindDatabaseStore<T>(database: () => Database | null | undefined, open: (db: Database) => Promise<T>): () => Promise<T>;
