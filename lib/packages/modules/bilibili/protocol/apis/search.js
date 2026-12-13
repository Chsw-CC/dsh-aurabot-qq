import { logInfo, loggerError } from "../support.js";
const orderSortValues = ['0', '1'];
const userTypeValues = ['0', '1', '2', '3'];
const durationValues = ['0', '1', '2', '3', '4'];
function toOrderSort(value) {
    return value === undefined ? undefined : orderSortValues[value];
}
function toUserType(value) {
    return value === undefined ? undefined : userTypeValues[value];
}
function toDuration(value) {
    return value === undefined ? undefined : durationValues[value];
}
function toCategoryId(value) {
    switch (value) {
        case 0:
            return '0';
        case 1:
            return '1';
        case 2:
            return '2';
        case 3:
            return '3';
        case 16:
            return '16';
        case 17:
            return '17';
        case 28:
            return '28';
        case 29:
            return '29';
        default:
            return undefined;
    }
}
export class SearchAPI {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    async comprehensiveSearch(keyword) {
        try {
            logInfo(`开始综合搜索: ${keyword}`);
            const res = await this.bot.http
                .getRenmuClient()
                .search.all({ keyword, page: 1, page_size: 20 }, true);
            return res;
        }
        catch (error) {
            loggerError('综合搜索时发生错误: ', error);
            return null;
        }
    }
    async searchUsers(keyword, options = {}) {
        try {
            logInfo(`开始搜索用户: ${keyword}`);
            const res = await this.bot.http.getRenmuClient().search.type({
                search_type: 'bili_user',
                keyword,
                page: options.page || 1,
                order: options.userOrder,
                order_sort: toOrderSort(options.orderSort),
                user_type: toUserType(options.userType),
            }, true);
            const users = res.result || [];
            logInfo(`用户搜索成功，找到 ${users.length} 个用户`);
            return users;
        }
        catch (error) {
            loggerError('搜索用户时发生错误: ', error);
            return [];
        }
    }
    async searchVideos(keyword, options = {}) {
        try {
            logInfo(`开始搜索视频: ${keyword}`);
            const res = await this.bot.http.getRenmuClient().search.type({
                search_type: 'video',
                keyword,
                page: options.page || 1,
                order: options.order,
                duration: toDuration(options.duration),
                tids: options.tids,
            }, true);
            const videos = res.result || [];
            logInfo(`视频搜索成功，找到 ${videos.length} 个视频`);
            return videos;
        }
        catch (error) {
            loggerError('搜索视频时发生错误: ', error);
            return [];
        }
    }
    async searchLive(keyword, options = {}) {
        try {
            logInfo(`开始搜索直播: ${keyword}`);
            const res = await this.bot.http.getRenmuClient().search.type({
                search_type: 'live',
                keyword,
                page: options.page || 1,
            }, true);
            const result = res.result || {};
            const liveRooms = result.live_room || [];
            const liveUsers = result.live_user || [];
            logInfo(`直播搜索成功，找到 ${liveRooms.length} 个直播间，${liveUsers.length} 个主播`);
            return { liveRooms, liveUsers };
        }
        catch (error) {
            loggerError('搜索直播时发生错误: ', error);
            return { liveRooms: [], liveUsers: [] };
        }
    }
    async searchArticles(keyword, options = {}) {
        try {
            logInfo(`开始搜索专栏: ${keyword}`);
            const res = await this.bot.http.getRenmuClient().search.type({
                search_type: 'article',
                keyword,
                page: options.page || 1,
                order: options.order,
                category_id: toCategoryId(options.categoryId),
            }, true);
            const articles = res.result || [];
            logInfo(`专栏搜索成功，找到 ${articles.length} 篇专栏`);
            return articles;
        }
        catch (error) {
            loggerError('搜索专栏时发生错误: ', error);
            return [];
        }
    }
    async searchUsersByName(username, exactMatch = false) {
        const users = await this.searchUsers(username, {
            userOrder: 'fans',
            orderSort: 0,
        });
        if (exactMatch) {
            return users.filter((user) => user.uname.toLowerCase() === username.toLowerCase());
        }
        return users;
    }
    async searchUpUsers(keyword, options = {}) {
        return this.searchUsers(keyword, {
            ...options,
            userType: 1,
        });
    }
}
