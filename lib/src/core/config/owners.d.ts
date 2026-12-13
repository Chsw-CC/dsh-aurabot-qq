export interface Owner {
    platform: string;
    userId: string;
    botId?: string;
    role?: 4 | 5;
    note?: string;
}
type OwnerSession = {
    platform: string;
    userId: string;
    bot: {
        id: string;
    };
};
type OwnerInput = {
    owners?: unknown;
};
export declare function ownersOf(input: OwnerInput): Owner[];
type AccountConfig = {
    owners?: Owner[];
    modules?: Record<string, {
        instanceBotIds?: string[];
        legacyOneBotInstances?: string[];
    }>;
};
export declare function accountOwners(cfg: AccountConfig, platform: string, botId: string): Owner[];
export declare function isOwnerOf(cfg: AccountConfig, source: OwnerSession | string | number, platform?: string, botId?: string): boolean;
type OwnerBot = {
    platform: string;
    id: string;
    status?: string;
};
export declare const isSandboxAccount: (platform: string, botId: string) => boolean;
export declare function setOwnerBots(list: () => OwnerBot[], sandbox?: (_platform: string, _id: string) => boolean): () => void;
export declare function primaryOwner(cfg: {
    owners?: Owner[];
}): Owner | undefined;
export declare function ownerId(cfg: {
    owners?: Owner[];
}): string;
export declare function ownerRoom(cfg: {
    owners?: Owner[];
}): string;
export declare function mainRoom(cfg: {
    owners?: Owner[];
}, type: 'private' | 'group', id: string): string;
export declare const personRoom: (cfg: {
    owners?: Owner[];
}, userId: string) => string;
export declare function isOwnerRoom(cfg: {
    owners?: Owner[];
}, key: unknown): boolean;
export declare function ownersForRoom(cfg: {
    owners?: Owner[];
}, key: unknown): string[];
export declare function ownersOn(cfg: {
    owners?: Owner[];
}, platform: string, botId: string): string[];
export {};
