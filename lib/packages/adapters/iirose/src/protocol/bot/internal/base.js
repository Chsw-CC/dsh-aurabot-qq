export class Internal {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    async send(data) {
        if (Object.hasOwn(data, 'private')) {
            return this.bot.sendMessage(`private:${data.private.userId}`, data.private.message);
        }
        else {
            return this.bot.sendMessage(this.bot.config.roomId, data.public.message);
        }
    }
}
export function internalMethods(methods) {
    return methods;
}
