import { type RawConfig } from './shared.ts';
export declare const legacyOneBot = "adapter-qq-onebot-v11";
export declare const oneBotModule = "adapter-onebot";
export declare const notRainMeowOneBotModule = "adapter-onebot-notrainmeow";
export declare function oneBotAccountId(instance: string, legacyInstances?: string[]): string;
export declare function migrateOneBotNotRainMeow(config: RawConfig): boolean;
export declare function migrateOneBot(config: RawConfig): boolean;
