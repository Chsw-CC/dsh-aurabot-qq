import type { Owner } from './owners.ts';
import { type Permissions, type FileGrant } from './permissions.ts';
export interface GlobalConfig {
    permissions: Permissions;
    delegatedFiles: FileGrant[];
    commandPrefixes: Array<string | null>;
    middlewareAfterCommand: boolean;
    owners: Owner[];
    ownerName: string;
    ownerLevel: 'full' | 'social' | 'chat';
    allow: {
        private: string[];
        groups: string[];
    };
}
export declare const GLOBAL_CONFIG_DEFAULTS: GlobalConfig;
export declare function commandPrefixesOf(cfg: any): Array<string | null>;
