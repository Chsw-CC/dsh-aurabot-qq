export type TargetType = 'group' | 'private' | 'channel';
export interface Target {
    platform: string;
    botId: string;
    type: TargetType;
    id: string;
}
