import type Schemastery from '@deepseek-ai/schemastery';
type SchemaNode = Schemastery<any, unknown, any>;
export type DynamicSchemaProvider = SchemaNode | ((draft: Record<string, unknown>) => SchemaNode | Promise<SchemaNode>);
export interface RuntimeCommandConfig {
    authority?: number;
    permissions?: string[];
}
export interface RuntimeMatchOptions {
    appel?: boolean;
    fuzzy?: boolean;
}
export interface RuntimeShortcut extends RuntimeMatchOptions {
    args?: unknown[];
    options?: Record<string, unknown>;
}
export interface RuntimeOption extends RuntimeCommandConfig {
    type?: string;
    fallback?: unknown;
    value?: unknown;
}
export type RuntimeLogger = Pick<Console, 'info' | 'warn' | 'error' | 'debug'>;
export interface PluginFiber {
    readonly uid: number | null;
    readonly state: number;
    dispose(): Promise<void>;
}
export interface RuntimeServices {
    timer: {
        setTimeout(fn: () => void, delay: number): () => void;
        setInterval(fn: () => void, delay: number): () => void;
    };
    scope: PluginFiber;
    lifecycle: {
        flush(): Promise<void>;
    };
    registry: {
        readonly size: number;
        has(plugin: Function | object): boolean;
        delete(plugin: Function | object): unknown;
    };
    reflect: {
        get(name: string, strict?: boolean): unknown;
        provide(name: string, value?: unknown): () => void;
    };
    permissions: {
        test(names: string[], session: unknown): Promise<boolean>;
    };
    schema: typeof Schemastery & {
        set(name: string, provider: DynamicSchemaProvider): void;
    };
}
export type { PluginHttp } from './http.ts';
