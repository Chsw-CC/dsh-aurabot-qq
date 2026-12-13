import { type Dependencies } from './dependency-declaration.ts';
import type { ServiceError } from '../service/registry.ts';
import { type SettingsField } from '../config/shape/schema.ts';
import { type ModuleManifest } from './manifest.ts';
export declare const API_VERSION = 3;
export declare const MIN_API_VERSION = 3;
export interface ModuleDef {
    id: string;
    name?: string;
    description?: string;
    usage?: string;
    configSections?: Array<{
        title: string;
        fields: string[];
    }>;
    version?: string;
    api?: number;
    packageDir?: string;
    kind?: 'plugin' | 'adapter' | 'service';
    reusable?: boolean;
    protocol?: string;
    filter?: boolean;
    panel?: string | ((...args: any[]) => unknown);
    inject?: Dependencies;
    capabilities?: string[];
    defaults?: Record<string, unknown>;
    settings?: Array<Omit<Partial<SettingsField>, 'type'> & {
        type?: string;
    }>;
    config?: unknown;
    apply?: (...args: never[]) => unknown;
    [key: string]: unknown;
}
export interface ModuleRecord {
    key: string;
    moduleId: string;
    instance?: string;
    id: string;
    def: ModuleDef;
    source: 'builtin' | 'user';
    exports: Record<string, any> | null;
    offs: Array<() => void>;
    tools: any[];
    toolSummary?: string | ((where: any) => string);
    contexts: any[];
    rules: any[];
    dshTools: any[];
    errors: any[];
    startedAt: number;
    dir?: string;
    lifetime: AbortController;
    stopped?: boolean;
    cleaning?: boolean;
    fallback?: boolean;
    replaces?: string;
}
export interface ModuleError {
    invalidConfig?: boolean;
    conflictWith?: string;
    service?: ServiceError;
    adapter?: boolean;
    message: string;
    at: number;
    source?: string;
    fallback?: boolean;
}
export interface UserModule {
    manifest?: ModuleManifest;
    id: string;
    dir: string;
    safe?: boolean;
    version?: string;
    [key: string]: unknown;
}
export declare const REPO: string;
export declare const PKG: string;
export declare const BUILTIN_DIR: string;
export declare const builtinDir: () => string;
export declare const ID_RE: RegExp;
export declare const DOC = "API.md";
export declare const TYPES = "aurabot.d.ts";
export declare const DOC_SRC = "sdk/API.md";
export declare const TYPES_SRC = "sdk/aurabot.d.ts";
export declare const userDir: () => string;
export declare function idDir(id: string): string;
export declare const instanceKey: (id: string, instance: string) => string;
export declare const INSTANCE_RE: RegExp;
export declare const SKIP_DIRS: Set<string>;
export declare const SNAP = ".aurabot-cache";
export declare function filesOf(dir: any, base?: any, out?: any[], exclude?: Set<string>): any[];
export declare function stampOf(dir: any, files?: Map<string, string>, exclude?: Set<string>): string;
export declare function stampOfTarget(u: any, files?: Map<string, string>): string;
export declare const entryOf: (dir: any) => string;
export declare function scanUser(root?: string): any[];
export declare function checkDef(def: any, id: any): string;
export declare function namedModuleDef(mod: any): {
    [k: string]: any;
};
