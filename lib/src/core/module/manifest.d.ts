import { type Dependencies } from './dependency-declaration.ts';
import type { SettingsField } from '../config/shape/schema.ts';
export interface ModuleManifest {
    configSections?: Array<{
        title: string;
        fields: string[];
    }>;
    settings: SettingsField[];
    id: string;
    owner: string;
    name: string;
    version: string;
    description: string;
    usage?: string;
    category: string;
    sidebarIcon?: string;
    kind: 'plugin' | 'adapter' | 'service';
    reusable: boolean;
    protocol?: string;
    platforms: string[];
    capabilities: string[];
    minPluginVersion: string;
    api: number;
    inject: Dependencies;
    requires: string[];
    panel: string;
    reloadOnConfig: boolean;
    entry: string;
    dir: string;
}
export interface ManifestResult {
    manifest: ModuleManifest | null;
    error: string;
}
export declare function entryOf(dir: string): string;
export declare function assertEsm(dir: string, entry: string): string;
export declare function readManifest(dir: string, options?: {
    id?: string;
}): ManifestResult;
