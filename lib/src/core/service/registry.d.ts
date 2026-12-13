export declare class ServiceError extends Error {
    constructor(name: string, readyWhenPresent: boolean, message: string);
    readonly service: string;
    readonly readyWhenPresent: boolean;
}
export declare class ServiceRegistry {
    private readonly view;
    constructor(view?: (_name: string, _provider: string | undefined, impl: object) => object);
    private readonly table;
    private readonly overrides;
    setOverride(name: string, service: object | null): void;
    private readonly listeners;
    onChange(listener: (name: string, present: boolean) => void): () => boolean;
    provide(name: string, impl: unknown, provider?: string): () => void;
    get<T = any>(name: string): T | null;
    provider(name: string): string;
    has(name: string): boolean;
    require<T = any>(name: string): T;
    names(): string[];
}
