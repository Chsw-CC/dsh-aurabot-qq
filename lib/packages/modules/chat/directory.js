export function createDirectory(botOf, log) {
    const accounts = new WeakMap();
    function account(bot) {
        let state = accounts.get(bot);
        if (!state) {
            state = { guilds: new Map(), friendIds: new Set() };
            accounts.set(bot, state);
        }
        return state;
    }
    async function membersOf(guildId) {
        const bot = botOf();
        if (!bot)
            return [];
        const guild = String(guildId);
        const cache = account(bot).guilds;
        const old = cache.get(guild);
        if (old && old.expires > Date.now()) {
            const members = await old.result;
            return bot === botOf() ? members : [];
        }
        const result = bot.getUserList(guild).catch((error) => {
            log.debug('获取成员列表失败', String(error));
            return old?.result ?? [];
        });
        cache.set(guild, { expires: Date.now() + 600_000, result });
        const members = await result;
        return bot === botOf() ? members : [];
    }
    async function userName(userId, guildId) {
        const bot = botOf();
        if (!bot)
            return '';
        if (guildId) {
            const member = (await membersOf(guildId)).find((m) => m.user.id === userId);
            if (member)
                return member.nick || member.user.name || member.user.nick || '';
        }
        const user = await bot.getUser(userId);
        return bot === botOf() ? user.name || user.nick || '' : '';
    }
    async function refreshFriends() {
        const bot = botOf();
        if (!bot)
            return;
        const state = account(bot);
        if (!state.friends || state.friends.expires <= Date.now()) {
            const result = bot
                .getFriendList()
                .then((friends) => new Set(friends.map((friend) => friend.id)))
                .catch((error) => {
                log.debug('获取好友列表失败', String(error));
                return state.friendIds;
            });
            state.friends = { expires: Date.now() + 300_000, result };
        }
        state.friendIds = await state.friends.result;
    }
    return {
        membersOf,
        userName,
        refreshFriends,
        isFriend(id) {
            const bot = botOf();
            return Boolean(bot && accounts.get(bot)?.friendIds.has(id));
        },
    };
}
