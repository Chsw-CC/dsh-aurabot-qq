import { logInfo, loggerError } from "../support.js";
import { BilibiliError } from "./types.js";
export class UserAPI {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    async followUser(uid) {
        try {
            const res = await this.bot.http.http.post('https://api.bilibili.com/x/relation/modify', new URLSearchParams({
                fid: uid,
                act: '1',
                re_src: '11',
                csrf: this.bot.http['biliJct'],
                csrf_token: this.bot.http['biliJct'],
            }), {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    Referer: `https://space.bilibili.com/${uid}/`,
                },
            });
            if (res.code === 0) {
                logInfo(`成功关注 UP 主: ${uid}`);
                return true;
            }
            else {
                loggerError(`关注 UP 主 ${uid} 失败: ${res.message} (Code: ${res.code})`);
                throw new BilibiliError(res.message, res.code);
            }
        }
        catch (error) {
            if (error instanceof BilibiliError) {
                throw error;
            }
            loggerError(`关注 UP 主 ${uid} 时发生错误: `, error);
            throw error;
        }
    }
    async unfollowUser(uid) {
        try {
            const res = await this.bot.http.http.post('https://api.bilibili.com/x/relation/modify', new URLSearchParams({
                fid: uid,
                act: '2',
                re_src: '11',
                csrf: this.bot.http['biliJct'],
                csrf_token: this.bot.http['biliJct'],
            }), {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    Referer: `https://space.bilibili.com/${uid}/`,
                },
            });
            if (res.code === 0) {
                logInfo(`成功取消关注 UP 主: ${uid}`);
                return true;
            }
            else {
                loggerError(`取消关注 UP 主 ${uid} 失败: ${res.message} (Code: ${res.code})`);
                throw new BilibiliError(res.message, res.code);
            }
        }
        catch (error) {
            if (error instanceof BilibiliError) {
                throw error;
            }
            loggerError(`取消关注 UP 主 ${uid} 时发生错误: `, error);
            throw error;
        }
    }
    async getFollowedUsers(maxPages = 10) {
        try {
            let page = 1;
            let hasMore = true;
            const allFollowings = [];
            while (hasMore && page <= maxPages) {
                const res = await this.bot.http.http.get('https://api.bilibili.com/x/relation/followings', {
                    params: {
                        vmid: this.bot.selfId,
                        pn: page,
                        ps: 50,
                        order: 'desc',
                        order_type: 'attention',
                    },
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                        Referer: `https://space.bilibili.com/${this.bot.selfId}/fans/follow`,
                    },
                });
                if (res.code === 0 && res.data?.list) {
                    allFollowings.push(...res.data.list);
                    hasMore = res.data.has_more;
                    page++;
                    if (hasMore && page <= maxPages) {
                        await this.bot.ctx.sleep(1000);
                    }
                }
                else {
                    loggerError(`获取关注列表失败: ${res.message} (Code: ${res.code})`);
                    hasMore = false;
                }
            }
            logInfo(`成功获取 ${allFollowings.length} 个关注的用户`);
            return allFollowings;
        }
        catch (error) {
            loggerError('获取关注的用户列表时发生错误: ', error);
            return [];
        }
    }
    async getUserInfo(uid) {
        try {
            try {
                const userInfo = await this.bot.http.getRenmuClient().user.getUserInfo(Number(uid), true);
                if (userInfo) {
                    logInfo(`成功获取用户 ${uid} 的信息`);
                    return userInfo;
                }
            }
            catch (error) {
                loggerError(`新包获取用户 ${uid} 信息失败，回退到原请求: `, error);
            }
            const res = await this.bot.http.http.get('https://api.bilibili.com/x/space/acc/info', {
                params: {
                    mid: uid,
                },
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    Referer: `https://space.bilibili.com/${uid}/`,
                },
            });
            if (res.code === 0 && res.data) {
                logInfo(`成功获取用户 ${uid} 的信息`);
                return res.data;
            }
            else {
                loggerError(`获取用户 ${uid} 信息失败: ${res.message} (Code: ${res.code})`);
                throw new BilibiliError(res.message, res.code);
            }
        }
        catch (error) {
            if (error instanceof BilibiliError) {
                throw error;
            }
            loggerError(`获取用户 ${uid} 信息时发生错误: `, error);
            throw error;
        }
    }
    async isFollowing(uid) {
        try {
            const res = await this.bot.http.http.get('https://api.bilibili.com/x/relation', {
                params: {
                    fid: uid,
                },
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    Referer: `https://space.bilibili.com/${uid}/`,
                },
            });
            if (res.code === 0 && res.data) {
                return [1, 2, 6].includes(Number(res.data.attribute));
            }
            else {
                loggerError(`检查关注状态失败: ${res.message} (Code: ${res.code})`);
                throw new BilibiliError(res.message, res.code);
            }
        }
        catch (error) {
            if (error instanceof BilibiliError) {
                throw error;
            }
            loggerError(`检查关注状态时发生错误: `, error);
            throw error;
        }
    }
    async batchCheckFollowing(uids) {
        const result = {};
        const batchSize = 10;
        for (let i = 0; i < uids.length; i += batchSize) {
            const batch = uids.slice(i, i + batchSize);
            const promises = batch.map(async (uid) => {
                const isFollowing = await this.isFollowing(uid);
                result[uid] = isFollowing;
                return { uid, isFollowing };
            });
            await Promise.all(promises);
            if (i + batchSize < uids.length) {
                await this.bot.ctx.sleep(1000);
            }
        }
        return result;
    }
}
