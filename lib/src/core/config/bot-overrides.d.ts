import { type PluginFields } from './plugin-settings.ts';
import { type RawConfig } from './state/shared.ts';
import type { AurabotConfig } from './shape/defaults.ts';
export interface BotOverrideEntry {
    adapterInstance?: string;
    platform?: string;
    botId?: string;
    config: RawConfig;
}
export type BotOverrideTable = Record<string, Record<string, BotOverrideEntry>>;
export interface ResolvedBotRef {
    platform: string;
    botId: string;
    key: string;
    adapterInstance?: string;
}
export type BotRef = string | null | undefined | {
    platform?: string;
    botId?: string;
    id?: string;
    selfId?: string;
    adapterInstance?: string;
    chatId?: string;
    bot?: {
        platform?: string;
        botId?: string;
        id?: string;
        selfId?: string;
        adapterInstance?: string;
    };
    target?: {
        platform?: string;
        botId?: string;
    };
    chat?: {
        chatId?: string;
    };
    session?: BotRef;
};
export declare function botOverrideKey(platform: string, botId: string): string;
export declare function parseBotOverrideKey(key: string): {
    platform: string;
    botId: string;
} | null;
export declare function resolveBotRef(bot: BotRef): ResolvedBotRef | null;
export declare function normalizeBotOverrides(raw: unknown): BotOverrideTable;
export declare function pluginDefaultConfig(cfg: Partial<AurabotConfig> & Record<string, any>, pluginId: string, options?: {
    defaults?: RawConfig;
    fields?: readonly Partial<{
        key: string;
        type?: string;
        fields?: readonly any[];
    }>[];
}): RawConfig;
export declare function findBotOverrideEntry(cfg: {
    botOverrides?: BotOverrideTable;
} | null | undefined, pluginId: string, ref: ResolvedBotRef): BotOverrideEntry | undefined;
export declare function configForBot<T extends RawConfig = RawConfig>(cfg: Partial<AurabotConfig> & Record<string, any>, pluginId: string, bot?: BotRef, options?: {
    defaults?: RawConfig;
    fields?: readonly Partial<{
        key: string;
        type?: string;
        fields?: readonly any[];
    }>[];
}): T;
export declare function publicBotOverrides(botOverrides: BotOverrideTable | undefined, schemas?: PluginFields): BotOverrideTable;
export declare function restoreBotOverrides(next: {
    botOverrides?: BotOverrideTable;
}, previous: {
    botOverrides?: BotOverrideTable;
} | undefined, incoming: unknown, schemas?: PluginFields): void;
export declare function pruneBotOverridesForAdapter(botOverrides: BotOverrideTable | undefined, matcher: {
    adapterInstance: string;
    matchesScope?: (scope: {
        platform: string;
        botId?: string;
    }) => boolean;
}): BotOverrideTable;
