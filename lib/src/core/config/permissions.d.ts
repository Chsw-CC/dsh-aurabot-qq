export declare const rankNames: string[];
export interface FileGrant {
    platform: string;
    botId: string;
    userId: string;
    directory: string;
    send: boolean;
}
export declare function fileGrants(raw: unknown): FileGrant[];
export declare const features: {
    chat: string;
    commands: string;
    tools: string;
    web: string;
    attachments: string;
    outputs: string;
    environment: string;
    drawing: string;
    media: string;
    planning: string;
    teaching: string;
    grants: string;
    management: string;
    localRead: string;
    localSend: string;
    localWrite: string;
    relay: string;
    harness: string;
};
export type Feature = keyof typeof features;
export type Permissions = Record<string, Feature[]>;
export declare function availableFeatures(rank: number): ("chat" | "media" | "commands" | "tools" | "web" | "attachments" | "outputs" | "environment" | "drawing" | "planning" | "teaching" | "grants" | "management" | "localRead" | "localSend" | "localWrite" | "relay" | "harness")[];
export declare function normalizePermissions(raw?: unknown): Permissions;
export declare function permits(cfg: any, rank: number, key: Feature): boolean;
export declare const fullHost: (cfg: any) => boolean;
export declare function toolFeature(name: string): Feature;
