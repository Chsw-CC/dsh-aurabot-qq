import type { CommandInfo } from '../../../types/plugin/pipeline.ts';
export declare const DELEGATED_COMMANDS: string[];
export declare function commandKey(info: Pick<CommandInfo, 'name' | 'module'>): string;
export declare function isDelegatedCommandKey(key: any): boolean;
export declare function delegatedCommandCatalog(commands?: CommandInfo[]): {
    key: string;
    label: string;
    description: any;
    group: string;
}[];
export declare function canDelegate(cfg: any, session: {
    type?: string;
    isPrivate?: boolean;
    userId?: string;
    authority?: number;
    bot?: {
        platform?: string;
        id?: string;
    };
}, key: string): boolean;
