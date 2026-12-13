import { OneBotBot } from "./bot.js";
export { OneBotBot };
export { inboundOf } from "./inbound.js";
export function createOneBotV11Spec(options) {
    const bot = new OneBotBot(options);
    return {
        platform: 'qq',
        name: options.name || 'QQ（OneBot v11）',
        async connect() {
            if (!options.isConnected())
                throw new Error('OneBot 网关还没连上');
            bot.markOnline();
            await bot.discoverNativeActions();
            return bot;
        },
        async disconnect() {
            bot.markOffline('适配器断开');
        },
    };
}
