export declare const cloudProviders: readonly ["fish-free", "breeze", "minimax", "volcano", "http"];
export type CloudProvider = (typeof cloudProviders)[number];
export interface KeyAccount {
    id: string;
    name: string;
    origin?: string;
    apiKey: string;
    apiKeySet?: boolean;
}
export interface KeyPool {
    strategy: 'balanced' | 'ordered';
    accounts: KeyAccount[];
}
export type KeyPools = Partial<Record<CloudProvider, KeyPool>>;
export type RawPool = {
    strategy?: unknown;
    accounts?: unknown;
} | null | undefined;
export type RawPools = Partial<Record<CloudProvider, RawPool>>;
export interface ProviderError {
    status?: number;
    retryAfter?: string | null;
    shared?: boolean;
}
export declare function normalizePools(raw: RawPools | null | undefined): KeyPools;
export declare function maskPools(pools: KeyPools | undefined): void;
export declare function restorePoolKeys(next: KeyPools, previous: KeyPools | undefined, incoming: RawPools | null | undefined): void;
export declare function retryDelay(header: unknown, now: number): number | null;
export interface RateMeta {
    status: number;
    retryAfter: string | null;
    shared: boolean;
}
export declare function rateMeta(response: Response, status?: number): RateMeta;
export type KeyRequest<T> = (key?: string) => Promise<T>;
export declare function createKeyRouter(now?: () => number): <T>(id: string, primary: string | undefined, pool: KeyPool | undefined, request: KeyRequest<T>, trackSingle?: boolean) => Promise<T>;
