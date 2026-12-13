import type { BotsAccessor, BotEvents, BotLike } from '../../../types/adapter/bot.ts';
import type { ConnectedBot } from '../../../types/adapter/protocol.ts';
export type { BotsAccessor } from '../../../types/adapter/bot.ts';
type Listener<K extends keyof BotEvents> = BotEvents[K];
export declare const botKey: (platform: string, id: string) => string;
export declare function findBot<T extends BotLike>(bots: Iterable<T>, id: string, platform?: string): T | undefined;
export declare class BotRegistry {
    readonly bots: ConnectedBot[];
    private readonly listeners;
    add(bot: ConnectedBot): void;
    remove(target: BotLike | string): boolean;
    get(id: string, platform?: string): ConnectedBot | undefined;
    list(): ConnectedBot[];
    on<K extends keyof BotEvents>(event: K, listener: Listener<K>): () => void;
    emit<K extends keyof BotEvents>(event: K, ...args: Parameters<Listener<K>>): void;
}
export declare function createBotsAccessor(registry: BotRegistry): BotsAccessor;
export declare function botCollection(source: BotLike[], wrap?: (bot: BotLike) => BotLike): BotsAccessor;
