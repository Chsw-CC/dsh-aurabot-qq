export declare const DEFAULT_GROUP_POLICY: {
    proactiveEnabled: boolean;
    engagedEnabled: any;
    interjectChance: number;
    cooldownSec: number;
    maxPerHour: number;
    quietHours: number[];
    guestQuietFrom: any;
    guestQuietTo: any;
    minRecentMessages: number;
    activeWindowSec: number;
    interests: string[];
    engagedMax: number;
    burstMax: number;
    burstWindowSec: number;
    ignoreAtOthers: boolean;
    mustMaxPerHour: number;
};
export declare function policyFor(global: any, overrides: any, groupId: any): any;
export declare function inQuietHours(hour: any, quiet: any): boolean;
export declare function groupBudgetReason(mode: string, policy: any, times: number[], now: number, exempt?: boolean): "" | "本小时被叫次数已达上限" | "旁听预算或间隔";
export declare function groupBurstReached(policy: any, times: number[], now: number): boolean;
export declare function decideGroupReply(p: any): {
    reply: boolean;
    mode: string;
    reason: any;
};
export declare function pickAutoReply(fresh: any): {
    mid: any;
    uid: any;
};
export declare function pickDirectRequester(fresh: any): {
    mid: string;
    uid: string;
};
export declare function engagedHint(run?: number): string;
export declare function sameNameNote(lines: any): string;
type RoleQueryOptions = Partial<Record<'fresh', boolean>>;
export declare const ROLE_LABEL: {
    owner: string;
    admin: string;
    member: string;
};
export declare function createGroupRoles({ bot, getConfig, log }: {
    bot: any;
    getConfig: any;
    log: any;
}): {
    get: (gid: any, { fresh }?: RoleQueryOptions) => Promise<any>;
    peek: (gid: any) => any;
    canManage: (role: any) => boolean;
    label: (role: any) => any;
};
export {};
