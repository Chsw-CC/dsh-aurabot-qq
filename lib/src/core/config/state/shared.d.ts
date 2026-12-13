export type RawConfig = Record<string, unknown>;
export declare const isObj: (v: unknown) => v is RawConfig;
export declare function deepMerge<T>(base: T, over: unknown): T;
