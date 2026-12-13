import { type RawConfig } from './state/shared.ts';
type Field = {
    key: string;
    type?: string;
    fields?: readonly Field[];
};
export type PluginFields = ReadonlyMap<string, readonly Field[]>;
export declare function mergePluginSettings(base: RawConfig, patch: unknown, fields: readonly Partial<Field>[]): RawConfig;
export declare function instanceSettings(settings: RawConfig | undefined, fields: readonly Partial<Field>[], instance?: string): RawConfig;
export declare function publicPluginSettings(ext: Record<string, RawConfig>, schemas: PluginFields): Record<string, RawConfig>;
export declare function restorePluginSettings(next: Record<string, RawConfig>, previous: Record<string, RawConfig>, incoming: unknown, schemas: PluginFields): void;
export {};
