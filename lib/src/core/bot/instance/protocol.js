import { setTimeout as delay } from 'node:timers/promises';
import { isBaseBotMethod, UnsupportedApiError } from "../index.js";
import { sentIds } from "../send-events.js";
const statusCode = {
    registered: 0,
    offline: 0,
    error: 0,
    connecting: 2,
    online: 1,
};
const profiles = new WeakMap();
export function botUser(wrapped, adapter) {
    const cached = profiles.get(wrapped);
    const live = adapter.user;
    const user = {
        ...(cached?.id === adapter.selfId && cached),
        ...(live?.id === adapter.selfId && live),
        id: adapter.selfId,
    };
    for (const key of ['name', 'nick', 'avatar']) {
        if (user[key] === undefined && typeof adapter[key] === 'string')
            user[key] = adapter[key];
    }
    return user;
}
export function rememberBotUser(bot, user) {
    if (user.id !== bot.selfId)
        return;
    const { id, name, nick, avatar, isBot } = user;
    const previous = profiles.get(bot);
    profiles.set(bot, Object.freeze({
        ...(previous?.id === id && previous),
        id,
        ...(name !== undefined && { name }),
        ...(nick !== undefined && { nick }),
        ...(avatar !== undefined && { avatar }),
        ...(isBot !== undefined && { isBot }),
    }));
}
export function loginSnapshot(bot) {
    const { name, nick, avatar, isBot } = bot.user ?? {};
    return {
        platform: bot.platform,
        status: statusCode[bot.status],
        user: {
            id: bot.selfId,
            ...(name !== undefined && { name }),
            ...(nick !== undefined && { nick }),
            ...(avatar !== undefined && { avatar }),
            ...(isBot !== undefined && { isBot }),
        },
    };
}
const writes = new Set([
    'editMessage',
    'deleteMessage',
    'handleFriendRequest',
    'handleGuildMemberRequest',
    'handleGuildRequest',
    'kickGuildMember',
    'muteGuildMember',
    'setGuildMemberRole',
    'unsetGuildMemberRole',
    'updateGuildRole',
    'deleteGuildRole',
    'updateChannel',
    'deleteChannel',
    'createReaction',
    'deleteReaction',
    'clearReaction',
    'updateMessage',
    'createDirectChannel',
    'createChannel',
    'createGuildRole',
]);
const queries = new Set([
    'getUser',
    'getFriendList',
    'getGuild',
    'getGuildList',
    'getUserList',
    'getChannel',
    'getChannelList',
    'getMessage',
    'getGuildMember',
    'getGuildRoleList',
    'getReactionList',
]);
const iterators = new Map(Object.entries({
    getFriendIter: 'getFriendPage',
    getGuildIter: 'getGuildPage',
    getChannelIter: 'getChannelPage',
    getGuildMemberIter: 'getGuildMemberList',
    getGuildRoleIter: 'getGuildRoleList',
    getReactionIter: 'getReactionList',
    getMessageIter: 'getMessagePage',
}));
const arrays = new Map(Object.entries({
    getFriendPage: 'getFriendList',
    getGuildPage: 'getGuildList',
    getChannelPage: 'getChannelList',
    getGuildMemberList: 'getUserList',
}));
async function* iterate(fetch) {
    const visited = new Set();
    let cursor;
    do {
        const page = await fetch(cursor);
        yield* page.data;
        cursor = page.next;
        if (cursor && visited.has(cursor))
            throw Error('适配器返回了重复的分页游标');
        if (cursor)
            visited.add(cursor);
    } while (cursor);
}
function nativeApi(bot, missing) {
    const source = bot.internal;
    const invoke = async (action, params, options) => {
        if (typeof source === 'function' && !isBaseBotMethod(source))
            return source.call(bot, action, params, options);
        if (source && typeof source === 'object' && !(action in Object.prototype)) {
            const method = source[action];
            if (typeof method === 'function')
                return method.call(source, params, options);
        }
        missing('internal.' + action);
        throw new UnsupportedApiError(bot, 'internal.' + action);
    };
    return new Proxy(invoke, {
        get(target, key, receiver) {
            if (key === 'then')
                return undefined;
            if (typeof key !== 'string' || key in target)
                return Reflect.get(target, key, receiver);
            return ((params, options) => invoke(key, params, options));
        },
    });
}
export async function broadcastMessages(bot, channels, content, interval = 0) {
    const ids = [];
    for (const [index, channel] of channels.entries()) {
        if (index && interval > 0)
            await delay(interval);
        ids.push(...sentIds(await bot.sendMessage(channel, content)));
    }
    return ids;
}
export function protocolMethods(bot, current, allowed, report, prepare) {
    const raw = (name) => {
        const method = Reflect.get(bot, name);
        return typeof method === 'function' && !isBaseBotMethod(method) ? method : undefined;
    };
    const missing = (name) => report('机器人实例 ' + bot.platform + '/' + current().id + ' 未实现 ' + name);
    function supports(name) {
        if (['getLogin', 'getSelf', 'getSelfId', 'broadcast', 'supportsApi'].includes(name))
            return true;
        const page = iterators.get(name);
        if (page)
            return supports(page);
        if (name === 'supportsEvent')
            return true;
        if (name === 'internal')
            return !!bot.internal && !isBaseBotMethod(bot.internal);
        if (!api.has(name) &&
            !['sendMessage', 'sendPrivateMessage', 'sendTyping', 'getFileUrl', 'updateMessage'].includes(name))
            return false;
        if (raw(name))
            return bot.supportsApi?.(name) ?? true;
        if (name === 'editMessage')
            return !!raw('updateMessage') && (bot.supportsApi?.('updateMessage') ?? true);
        if (name === 'getMessagePage')
            return !!raw('getMessageList') && (bot.supportsApi?.('getMessageList') ?? true);
        if (name === 'getMessageList')
            return !!raw('getMessagePage') && (bot.supportsApi?.('getMessagePage') ?? true);
        const list = arrays.get(name);
        return !!list && supports(list);
    }
    const api = new Map();
    for (const name of [
        ...writes,
        ...queries,
        ...arrays.keys(),
        'getMessagePage',
        'getMessageList',
    ]) {
        const invoke = async (...args) => {
            if (!supports(name))
                throw new UnsupportedApiError(current(), name);
            if (writes.has(name) && !allowed())
                throw Error('机器人已断开');
            if (name === 'deleteMessage') {
                for (const id of Array.isArray(args[1]) ? args[1] : [args[1]]) {
                    if (!allowed())
                        throw Error('机器人已断开');
                    await bot.deleteMessage(args[0], id);
                }
                return;
            }
            if (name === 'editMessage') {
                const content = await prepare(args[2]);
                if (!allowed())
                    throw Error('机器人已断开');
                await (raw(name) ?? raw('updateMessage')).call(bot, args[0], args[1], content);
                return;
            }
            const method = raw(name);
            if (method)
                return method.apply(bot, args);
            if (name === 'getMessagePage')
                return { data: await bot.getMessageList(args[0], args[1]) };
            if (name === 'getMessageList')
                return (await bot.getMessagePage(args[0], args[1])).data;
            const list = arrays.get(name);
            const arity = name === 'getChannelPage' || name === 'getGuildMemberList' ? 1 : 0;
            return { data: args[arity] ? [] : await raw(list).apply(bot, args.slice(0, arity)) };
        };
        api.set(name, async (...args) => {
            try {
                return await invoke(...args);
            }
            catch (error) {
                if (error?.code === 'UNSUPPORTED_API')
                    missing(name);
                throw error;
            }
        });
    }
    for (const [name, page] of iterators) {
        api.set(name, (...args) => iterate(async (cursor) => {
            if (name !== 'getMessageIter')
                return api.get(page)(...args, cursor);
            const result = await current().getMessagePage(args[0], {
                next: cursor,
                direction: 'before',
            });
            return { data: result.data, next: result.prev ?? result.next };
        }));
    }
    api.set('broadcast', (channels, content, interval) => broadcastMessages(current(), channels, content, interval));
    api.set('supportsApi', supports);
    let profileRequest = 0;
    async function readProfile(read, userOf) {
        const wrapped = current();
        const previous = profiles.get(wrapped);
        const request = ++profileRequest;
        const id = bot.selfId;
        const status = bot.status;
        const result = await read();
        if (request === profileRequest &&
            profiles.get(wrapped) === previous &&
            bot.status === status &&
            (!id || bot.selfId === id)) {
            rememberBotUser(wrapped, userOf(result));
        }
        return result;
    }
    api.set('getLogin', async () => {
        if (raw('getLogin'))
            return readProfile(() => bot.getLogin(), (login) => login.user);
        const login = loginSnapshot(current());
        if (bot.status === 'online')
            login.user = await current().getSelf();
        return login;
    });
    if (!bot.sendTyping)
        api.set('sendTyping', async () => { });
    if (!bot.getFileUrl)
        api.set('getFileUrl', async (_id, file) => file.url ?? '');
    api.set('getSelf', () => readProfile(() => (raw('getSelf') ? bot.getSelf() : Promise.resolve(current().user)), (user) => user));
    api.set('getSelfId', () => bot.selfId);
    api.set('internal', nativeApi(bot, missing));
    return api;
}
