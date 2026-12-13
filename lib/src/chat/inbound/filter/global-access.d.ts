export interface InboundRule {
    platform: string;
    botId?: string;
    id: string;
    enforced?: true;
    channels?: '*' | string[];
}
export interface InboundAccess {
    allBots?: Array<{
        platform: string;
        botId: string;
    }>;
    platformLimits?: Array<{
        platform: string;
        limitGroups: boolean;
        limitPrivate: boolean;
        blacklistEnabled?: boolean;
    }>;
    limitGroups: boolean;
    limitPrivate: boolean;
    groups: InboundRule[];
    privateUsers: InboundRule[];
    blacklistEnabled?: boolean;
    blockedGroups?: InboundRule[];
    blockedUsers: InboundRule[];
}
export declare const defaultInboundAccess: InboundAccess;
type Actor = {
    platform: string;
    id: string;
};
type Incoming = {
    type: string;
    channelId: string;
    userId: string;
};
export declare function isChannelPrefixRule(value: unknown): value is string;
export declare function validInboundAccess(value: unknown): value is InboundAccess;
export declare function acceptsInbound(gate: InboundAccess | undefined, bot: Actor, message: Incoming): boolean;
export declare function listMembership(gate: InboundAccess | undefined, bot: Actor, message: Incoming, includeWholeBot?: boolean): 'blacklisted' | 'whitelisted' | 'ordinary';
type Owner = {
    platform: string;
    botId?: string;
    userId: string;
    role?: 4 | 5;
};
export declare function allowNewOwnerChats(gate: InboundAccess, owners: Owner[], previous?: Owner[]): InboundAccess;
export {};
