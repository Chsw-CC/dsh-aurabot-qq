export class BotStateError extends Error {
    code = 'AURABOT_DELIVERY';
    outcome = 'rejected';
    constructor(bot, action) {
        super(`bot ${bot.id}（${bot.platform}）当前状态 ${bot.status}，不能执行 ${action}`);
        this.name = 'BotStateError';
    }
}
export function assertOnline(bot, action) {
    if (bot.status !== 'online')
        throw new BotStateError(bot, action);
}
export function targetOfBot(bot, type, id) {
    return { platform: bot.platform, botId: bot.id, type, id };
}
export class UnsupportedApiError extends Error {
    code = 'UNSUPPORTED_API';
    constructor(bot, api) {
        super(`${bot.platform}/${bot.id} 不支持 ${api}`);
        this.name = 'UnsupportedApiError';
    }
}
export class Bot {
    createMessageEncoder(channelId, options) {
        throw new UnsupportedApiError(this, 'sendMessage');
    }
    async sendMessage(channelId, content, options) {
        return this.createMessageEncoder(channelId, options).send(content);
    }
    async internal(action, params, options) {
        void params;
        void options;
        throw new UnsupportedApiError(this, `internal(${action})`);
    }
    getSelfId() {
        return this.selfId;
    }
    async getSelf() {
        return { id: this.selfId };
    }
    async getUser(userId) {
        void userId;
        throw new UnsupportedApiError(this, 'getUser');
    }
    async getFriendList() {
        throw new UnsupportedApiError(this, 'getFriendList');
    }
    async getGuild(guildId) {
        void guildId;
        throw new UnsupportedApiError(this, 'getGuild');
    }
    async getGuildList() {
        throw new UnsupportedApiError(this, 'getGuildList');
    }
    async getUserList(guildId) {
        void guildId;
        throw new UnsupportedApiError(this, 'getUserList');
    }
    async getChannel(channelId, type) {
        void channelId;
        throw new UnsupportedApiError(this, 'getChannel');
    }
    async getChannelList(guildId) {
        void guildId;
        throw new UnsupportedApiError(this, 'getChannelList');
    }
    async getMessage(channelId, messageId) {
        void channelId;
        void messageId;
        throw new UnsupportedApiError(this, 'getMessage');
    }
    async getMessagePage(channelId, query) {
        return { data: await this.getMessageList(channelId, query) };
    }
    async getMessageList(channelId, query) {
        if (this.getMessagePage !== Bot.prototype.getMessagePage)
            return (await this.getMessagePage(channelId, query)).data;
        throw new UnsupportedApiError(this, 'getMessageList');
    }
    async deleteMessage(channelId, messageId) {
        void channelId;
        void messageId;
        throw new UnsupportedApiError(this, 'deleteMessage');
    }
    async updateMessage(channelId, messageId, content) {
        void channelId;
        void messageId;
        void content;
        throw new UnsupportedApiError(this, 'updateMessage');
    }
    async createReaction(channelId, messageId, emoji) {
        void channelId;
        void messageId;
        void emoji;
        throw new UnsupportedApiError(this, 'createReaction');
    }
    async deleteReaction(channelId, messageId, emoji) {
        void channelId;
        void messageId;
        void emoji;
        throw new UnsupportedApiError(this, 'deleteReaction');
    }
    async sendTyping(channelId, type) {
        void channelId;
        void type;
    }
    async getFileUrl(channelId, file, type) {
        void channelId;
        void type;
        return file.url || '';
    }
}
const baseMethod = Symbol.for('@aurabot/plugin-api/base-bot-method');
for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(Bot.prototype))) {
    if (name !== 'constructor' && typeof descriptor.value === 'function')
        Object.defineProperty(descriptor.value, baseMethod, { value: true });
}
export function isBaseBotMethod(value) {
    return typeof value === 'function' && Object.hasOwn(value, baseMethod);
}
export function botApiStubs(id = '') {
    const fail = (api) => async () => {
        throw new Error(`${id || 'bot'} 不支持 ${api}`);
    };
    return {
        getSelfId: () => id,
        getSelf: async () => ({ id }),
        getUser: fail('getUser'),
        getFriendList: fail('getFriendList'),
        getGuild: fail('getGuild'),
        getGuildList: fail('getGuildList'),
        getUserList: fail('getUserList'),
        getChannel: fail('getChannel'),
        getChannelList: fail('getChannelList'),
        getMessage: fail('getMessage'),
        getMessagePage: fail('getMessagePage'),
        getMessageList: fail('getMessageList'),
        deleteMessage: fail('deleteMessage'),
        updateMessage: fail('updateMessage'),
        createReaction: fail('createReaction'),
        deleteReaction: fail('deleteReaction'),
        internal: fail('internal'),
        sendTyping: async () => { },
        getFileUrl: async (_channelId, file) => file.url || '',
    };
}
