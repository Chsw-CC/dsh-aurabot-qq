import type { Database } from 'minato';
import type { UsageRow, SessionCursor } from './usage.ts';
declare module 'minato' {
    interface Tables {
        usage_entry: Required<UsageRow>;
        usage_cursor: {
            id: string;
            at: number;
            value: SessionCursor;
        };
        usage_meta: {
            key: string;
            value: number;
        };
    }
}
export declare const count: (v: unknown) => number;
declare function records(db: Database): {
    put(row: UsageRow): Promise<void>;
    module(id: string): Promise<string>;
    cursor(id: string): Promise<SessionCursor>;
    save: (id: string, value: SessionCursor) => Promise<import("minato").Driver.WriteResult>;
};
export declare function openUsage(db: Database, dir: string): Promise<{
    transaction: (fn: (store: ReturnType<typeof records>) => Promise<void>) => Promise<any>;
    startedAt: number;
    rows: (a: number, b: number) => Promise<Required<UsageRow>[]>;
    first(): Promise<number>;
    prune(cut: number): Promise<void>;
    put(row: UsageRow): Promise<void>;
    module(id: string): Promise<string>;
    cursor(id: string): Promise<SessionCursor>;
    save: (id: string, value: SessionCursor) => Promise<import("minato").Driver.WriteResult>;
}>;
export {};
