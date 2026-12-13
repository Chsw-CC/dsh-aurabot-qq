import { existsSync } from 'node:fs';
export declare function dshHome(): string;
export declare function dataDir(...parts: any[]): string;
export declare function pluginDataDir(id: string, instance?: string): string;
export declare function ensureDir(p: any): any;
export declare function readJson(file: any, fallback: any): any;
export declare function writeJson(file: any, value: any): void;
export { existsSync };
