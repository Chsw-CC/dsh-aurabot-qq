import type { Database } from 'minato';
declare module 'minato' {
    interface Tables {
        aurabot_import: {
            id: string;
        };
    }
}
type ImportTable = (row: Record<string, any>, tx: Database, version: number) => Promise<unknown>;
export declare function importLegacyTables(db: Database, file: string, id: string, tables: Record<string, ImportTable>, orderBy?: Record<string, string>): Promise<void>;
export {};
