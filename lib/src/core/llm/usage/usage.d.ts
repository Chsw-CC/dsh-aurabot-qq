import type { Database } from 'minato';
export declare const KEEP_DAYS = 90;
export interface ModelUsage {
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
}
export interface UsageRow {
    at: number;
    module: string;
    chat: string;
    provider: string;
    model: string;
    in: number;
    out: number;
    cached: number;
    written?: number;
    runs?: number;
    task?: string;
    id?: string;
}
export interface SessionCursor {
    seq: number;
    at: number;
    model: string;
    provider: string;
    last: {
        turn?: number;
        step?: number;
        id: string;
    } | null;
    tool?: {
        module: string;
        turn?: number;
    } | null;
}
interface SessionEventData {
    provider?: string;
    model?: string;
    name?: string;
    turn?: number;
    step?: number;
    usage?: ModelUsage;
    stream?: Array<{
        type?: string;
        usage?: ModelUsage;
    }> | {
        chunks?: Array<{
            type?: string;
            usage?: ModelUsage;
        }>;
    };
    header?: {
        config?: {
            provider?: string;
            model?: string;
        };
    };
}
interface SessionEvent {
    seq: number;
    time?: number;
    type: string;
    data?: SessionEventData;
}
export declare function moduleOfTool(name: unknown): string;
export declare function moduleLabel(key: unknown): string;
export declare const OTHER_BACKGROUND = "\u5176\u4ED6\u540E\u53F0\u4EFB\u52A1";
export declare function moduleOf(row: UsageRow | null | undefined): string;
export declare const drainUsage: () => Promise<unknown>;
export declare function closeUsage(): Promise<unknown>;
export declare function initUsage(database: () => Database | null): void;
export interface RecordUsageOptions {
    module?: string;
    task?: string;
    chat?: string;
    provider?: string;
    model?: string;
    usage?: ModelUsage | null;
    at?: number;
    id?: string;
}
export declare function recordUsage(options?: RecordUsageOptions): Promise<any>;
export declare function recordRetrievalUsage(task: string, model: string, usage: {
    prompt_tokens?: number;
    total_tokens?: number;
} | null | undefined): void;
export declare function recordSessionUsage(sessionId: string, chat: string, event: SessionEvent | null | undefined, target?: {
    model?: string;
    provider?: string;
}): void;
interface Query {
    now?: number;
    range?: string;
    from?: string;
    to?: string;
}
export declare function usageReport({ now, range, from, to, }?: Query): Promise<{
    range: string;
    days: number;
    startedAt: number;
    firstRecordAt: number;
    writeFailed: boolean;
    ranges: {
        [k: string]: {
            byModule: {
                runs: number;
                promptTokens: number;
                completionTokens: number;
                cachedTokens: number;
                cacheWriteTokens: number;
                totalTokens: number;
                cacheHitRate: number | null;
                key: string;
            }[];
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
        };
    };
    current: {
        byChat: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
            key: string;
        }[];
        background: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
        };
        byModule: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
            key: string;
        }[];
        byMemoryTask: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
            key: string;
        }[];
        byModel: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
            key: string;
        }[];
        byDay: {
            runs: number;
            promptTokens: number;
            completionTokens: number;
            cachedTokens: number;
            cacheWriteTokens: number;
            totalTokens: number;
            cacheHitRate: number | null;
            key: string;
        }[];
        runs: number;
        promptTokens: number;
        completionTokens: number;
        cachedTokens: number;
        cacheWriteTokens: number;
        totalTokens: number;
        cacheHitRate: number | null;
    };
}>;
export {};
