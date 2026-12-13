import type { Target, TargetType } from '../../types/core/target.ts';
export interface Room {
    kind: TargetType;
    id: string;
    platform: string;
    botId: string;
}
export declare function roomKey(target: Pick<Target, 'platform' | 'botId' | 'type' | 'id'>): string;
export declare function roomOf(key: unknown): Room | null;
export declare const roomId: (key: unknown) => string;
export declare const isGroupRoom: (key: unknown) => boolean;
export declare function isSharedRoom(key: unknown): boolean;
export declare const sharedRoomId: (key: unknown) => string;
export declare const isPrivateRoom: (key: unknown) => boolean;
export declare const groupOf: (key: unknown) => string;
export declare const userOf: (key: unknown) => string;
export declare function targetOfRoom(key: unknown): Target | null;
export declare function targetForAccount(key: unknown, bot: {
    platform: string;
    id: string;
} | undefined): Target;
export declare function scopeOfRoom(key: unknown): {
    platform: string;
    botId: string;
};
export declare function sameRoomAccount(left: unknown, right: unknown): boolean;
export declare function sameRoomKind(key: unknown, kind: TargetType, id: string): boolean;
