import { type BotRef } from '../../config/bot-overrides.ts';
import type { RawConfig } from '../../config/state/shared.ts';
import type { PluginContext } from '../../../types/plugin/ctx.ts';
import type { Context as RuntimeContext } from './runtime.ts';
export declare function currentBotRef(): BotRef | undefined;
export declare function withActiveBot<T>(bot: BotRef | undefined, fn: () => T): T;
export interface BotScope<C extends RawConfig = RawConfig> {
    readonly platform: string;
    readonly botId: string;
    readonly key: string;
    readonly adapterInstance?: string;
    readonly signal: AbortSignal;
    readonly config: C;
    readonly ctx: PluginContext;
    enqueue<T>(task: (scope: BotScope<C>) => T | PromiseLike<T>, options?: {
        queue?: string;
    }): Promise<T>;
    state<T>(name: string, init: (scope: BotScope<C>) => T, dispose?: (value: T) => unknown): T;
    dataDir(...parts: string[]): string;
    tempDir(...parts: string[]): string;
    onDispose(fn: () => unknown): () => void;
    dispose(): void;
}
export interface BotScopeMatcher {
    adapterInstance?: string;
    matchesScope?: (scope: {
        platform: string;
        botId?: string;
    }) => boolean;
}
export declare function createBotScopeManager(options: {
    pluginId: string;
    native: RuntimeContext;
    scopedView: (selection: RuntimeContext) => PluginContext;
    readConfigForBot: (bot?: BotRef) => RawConfig;
    adapterInstanceOf?: (platform: string, botId: string) => string | undefined;
    dataDir: (...parts: string[]) => string;
    tempDir: (...parts: string[]) => string;
    onPluginDispose: (fn: () => unknown) => () => void;
    registerScopeDisposer?: (fn: (matcher?: BotScopeMatcher) => void) => () => void;
}): {
    configForBot<C extends RawConfig = RawConfig>(bot?: BotRef): C;
    botScope: <C extends RawConfig = RawConfig>(bot?: BotRef) => BotScope<C>;
    forBot<T, C extends RawConfig = RawConfig>(bot: BotRef, factory: (scope: BotScope<C>) => T, opts?: {
        key?: string;
        dispose?: (value: T) => unknown;
    }): T;
    botScopes(): BotScope[];
    disposeBotScope(bot: BotRef): boolean;
};
