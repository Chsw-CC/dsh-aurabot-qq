import { loginfolive, loggerError } from "../support.js";
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDataFilePath } from "../support.js";
export class LiveAPI {
    bot;
    ctx;
    pollIntervalId = null;
    isPolling = false;
    pollInterval = 30000;
    currentLiveUsers = [];
    dataFilePath;
    constructor(bot, ctx) {
        this.bot = bot;
        this.ctx = ctx;
        this.dataFilePath = getDataFilePath(ctx, this.bot.selfId, 'bilibili-live', 'current-live-users.json');
        this.loadCurrentLiveUsers();
    }
    ensureDataDir() {
        const dir = path.dirname(this.dataFilePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    }
    loadCurrentLiveUsers() {
        try {
            this.ensureDataDir();
            if (fs.existsSync(this.dataFilePath)) {
                const data = fs.readFileSync(this.dataFilePath, 'utf-8');
                const parsed = JSON.parse(data);
                this.currentLiveUsers = parsed.currentLiveUsers || [];
                loginfolive(`加载了 ${this.currentLiveUsers.length} 个当前直播用户记录`);
            }
        }
        catch (error) {
            loggerError('加载当前直播用户数据失败:', error);
            this.currentLiveUsers = [];
        }
    }
    saveCurrentLiveUsers() {
        try {
            this.ensureDataDir();
            const data = {
                currentLiveUsers: this.currentLiveUsers,
                updateTime: Date.now(),
            };
            fs.writeFileSync(this.dataFilePath, JSON.stringify(data, null, 2));
        }
        catch (error) {
            loggerError('保存当前直播用户数据失败:', error);
        }
    }
    generateLiveUserHash(liveUser) {
        const keyInfo = {
            mid: liveUser.mid,
            room_id: liveUser.room_id,
            title: liveUser.title,
            uname: liveUser.uname,
        };
        return crypto.createHash('md5').update(JSON.stringify(keyInfo)).digest('hex');
    }
    liveUserToSummary(liveUser) {
        return {
            mid: liveUser.mid,
            uname: liveUser.uname,
            room_id: liveUser.room_id,
            title: liveUser.title,
            hash: this.generateLiveUserHash(liveUser),
            timestamp: Date.now(),
        };
    }
    async getLiveUsers() {
        loginfolive('尝试获取当前正在直播的UP主列表');
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文或HTTP客户端已停用，跳过获取直播列表');
                return [];
            }
            const res = await this.bot.http.http.get('https://api.bilibili.com/x/polymer/web-dynamic/v1/portal', {
                params: {
                    up_list_more: 1,
                    web_location: '333.1365',
                },
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                },
            });
            if (res.code === 0) {
                const liveUsers = res.data?.live_users?.items || [];
                if (liveUsers.length > 0) {
                    loginfolive(`成功获取 ${liveUsers.length} 个正在直播的UP主`);
                }
                else {
                    loginfolive(`当前没有UP主在直播 (Code: ${res.code})`);
                }
                return liveUsers;
            }
            else {
                loggerError(`获取直播列表失败: ${res.message} (Code: ${res.code})`);
                return [];
            }
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，跳过获取直播列表');
                return [];
            }
            loggerError('获取直播列表时发生错误: ', error);
            return null;
        }
    }
    startLivePolling(interval = 30000) {
        if (this.isPolling) {
            loginfolive('直播监听已在运行中');
            return;
        }
        if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
            loginfolive('上下文已停用，无法启动直播监听');
            return;
        }
        this.pollInterval = interval;
        this.isPolling = true;
        loginfolive(`开始监听直播状态更新，轮询间隔: ${interval}ms`);
        this.initializeCurrentLiveUsers().catch((error) => {
            if (error.code !== 'INACTIVE_EFFECT') {
                loggerError('初始化当前直播列表失败: ', error);
            }
        });
        if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
            loginfolive('初始化过程中上下文已停用，停止启动直播监听');
            this.isPolling = false;
            return;
        }
        try {
            this.pollIntervalId = this.ctx.setInterval(async () => {
                if (this.ctx.scope.isActive) {
                    await this.checkForLiveStatusChanges();
                }
                else {
                    loginfolive('上下文已停用，停止直播监听');
                    this.stopLivePolling();
                }
            }, this.pollInterval);
        }
        catch (error) {
            if (error.message?.includes('inactive context')) {
                loginfolive('上下文已停用，无法创建定时器');
                this.isPolling = false;
                return;
            }
            loggerError('创建直播监听定时器时发生错误: ', error);
            this.isPolling = false;
        }
    }
    stopLivePolling() {
        if (!this.isPolling) {
            return;
        }
        if (this.pollIntervalId) {
            this.pollIntervalId();
            this.pollIntervalId = null;
        }
        this.isPolling = false;
        this.currentLiveUsers = [];
        loginfolive('已停止直播监听并清理缓存');
    }
    async initializeCurrentLiveUsers() {
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文已停用，跳过初始化');
                return;
            }
            loginfolive('正在初始化当前直播列表...');
            const liveUsers = await this.getLiveUsers();
            if (liveUsers === null) {
                loginfolive('由于网络错误无法获取直播列表，跳过初始化');
                return;
            }
            if (liveUsers.length === 0) {
                loginfolive('初始化完成：当前没有UP主在直播');
                this.currentLiveUsers = [];
                this.saveCurrentLiveUsers();
                return;
            }
            this.currentLiveUsers = liveUsers.map((user) => this.liveUserToSummary(user));
            this.saveCurrentLiveUsers();
            loginfolive(`初始化当前直播列表完成，共 ${this.currentLiveUsers.length} 个UP主正在直播，即将打印前5个进行视检：`);
            this.currentLiveUsers.slice(0, 5).forEach((summary, index) => {
                loginfolive(`  ${index + 1}. ${summary.uname} (${summary.mid}) - 房间号: ${summary.room_id} - ${summary.title}`);
            });
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，跳过初始化');
                return;
            }
            loggerError('初始化当前直播列表时发生错误: ', error);
        }
    }
    async checkForLiveStatusChanges() {
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文已停用，跳过直播状态检查');
                return;
            }
            loginfolive('开始检查直播状态变化...');
            const currentLiveUsers = await this.getLiveUsers();
            if (currentLiveUsers === null) {
                loginfolive('由于网络错误无法获取直播列表，跳过本次状态检查');
                return;
            }
            const currentSummaries = currentLiveUsers.map((user) => this.liveUserToSummary(user));
            loginfolive(`获取到 ${currentSummaries.length} 个正在直播的UP主，开始比对...`);
            const newLiveUsers = [];
            for (let i = 0; i < currentSummaries.length; i++) {
                const currentSummary = currentSummaries[i];
                const existingIndex = this.currentLiveUsers.findIndex((existing) => existing.mid === currentSummary.mid);
                if (existingIndex === -1) {
                    newLiveUsers.push(currentLiveUsers[i]);
                    loginfolive(`发现新开播: ${currentSummary.uname} (${currentSummary.mid}) - ${currentSummary.title}`);
                }
                else {
                    const existingSummary = this.currentLiveUsers[existingIndex];
                    if (existingSummary.hash !== currentSummary.hash) {
                        loginfolive(`发现直播信息更新: ${currentSummary.uname} (${currentSummary.mid}) - ${currentSummary.title}`);
                        await this.emitLiveUpdateEvent(currentLiveUsers[i]);
                    }
                }
            }
            const endedLiveUsers = [];
            for (const existingSummary of this.currentLiveUsers) {
                const stillLive = currentSummaries.find((current) => current.mid === existingSummary.mid);
                if (!stillLive) {
                    endedLiveUsers.push(existingSummary);
                    loginfolive(`发现下播: ${existingSummary.uname} (${existingSummary.mid})`);
                }
            }
            if (newLiveUsers.length > 0) {
                loginfolive(`总共发现 ${newLiveUsers.length} 个新开播的UP主`);
                for (const liveUser of newLiveUsers) {
                    await this.emitLiveStartEvent(liveUser);
                    await this.ctx.sleep(100);
                }
            }
            if (endedLiveUsers.length > 0) {
                loginfolive(`总共发现 ${endedLiveUsers.length} 个下播的UP主`);
                for (const endedUser of endedLiveUsers) {
                    await this.emitLiveEndEvent(endedUser);
                    await this.ctx.sleep(100);
                }
            }
            if (newLiveUsers.length === 0 && endedLiveUsers.length === 0) {
                loginfolive('未发现直播状态变化');
            }
            this.currentLiveUsers = currentSummaries;
            this.saveCurrentLiveUsers();
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，停止直播监听');
                this.stopLivePolling();
                return;
            }
            loggerError('检查直播状态变化时发生错误: ', error);
        }
    }
    async emitLiveStartEvent(liveUser) {
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            const eventData = {
                type: 'live_start',
                user: {
                    mid: liveUser.mid,
                    uname: liveUser.uname,
                    face: liveUser.face,
                },
                room: {
                    room_id: liveUser.room_id,
                    title: liveUser.title,
                    jump_url: liveUser.jump_url,
                },
                timestamp: Date.now(),
                rawData: liveUser,
            };
            loginfolive(`触发开播事件: UP主 ${liveUser.uname} (${liveUser.mid}) 开始直播 - ${liveUser.title}`);
            this.ctx.emit('bilibili/live-update', eventData);
            this.ctx.emit('bilibili/live-start', eventData);
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            loggerError('触发开播事件时发生错误: ', error);
        }
    }
    async emitLiveEndEvent(endedUser) {
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            const eventData = {
                type: 'live_end',
                user: {
                    mid: endedUser.mid,
                    uname: endedUser.uname,
                    face: '',
                },
                room: {
                    room_id: endedUser.room_id,
                    title: endedUser.title,
                    jump_url: `https://live.bilibili.com/${endedUser.room_id}`,
                },
                timestamp: Date.now(),
                rawData: endedUser,
            };
            loginfolive(`触发下播事件: UP主 ${endedUser.uname} (${endedUser.mid}) 结束直播`);
            this.ctx.emit('bilibili/live-update', eventData);
            this.ctx.emit('bilibili/live-end', eventData);
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            loggerError('触发下播事件时发生错误: ', error);
        }
    }
    async emitLiveUpdateEvent(liveUser) {
        try {
            if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            const eventData = {
                type: 'live_update',
                user: {
                    mid: liveUser.mid,
                    uname: liveUser.uname,
                    face: liveUser.face,
                },
                room: {
                    room_id: liveUser.room_id,
                    title: liveUser.title,
                    jump_url: liveUser.jump_url,
                },
                timestamp: Date.now(),
                rawData: liveUser,
            };
            loginfolive(`触发直播更新事件: UP主 ${liveUser.uname} (${liveUser.mid}) 更新直播信息`);
            this.ctx.emit('bilibili/live-update', eventData);
            this.ctx.emit('bilibili/live-info-update', eventData);
        }
        catch (error) {
            if (error.code === 'INACTIVE_EFFECT') {
                loginfolive('上下文已停用，跳过事件触发');
                return;
            }
            loggerError('触发直播更新事件时发生错误: ', error);
        }
    }
    isPollingActive() {
        return this.isPolling;
    }
    setPollInterval(interval) {
        this.pollInterval = interval;
        if (this.isPolling) {
            this.stopLivePolling();
            this.startLivePolling(interval);
        }
    }
    getCurrentLiveUsersSummary() {
        return this.currentLiveUsers.slice();
    }
    async manualCheck() {
        if (!this.ctx.scope.isActive || this.bot.http.isDisposed) {
            loginfolive('上下文已停用，无法执行手动检查');
            return;
        }
        if (!this.isPolling) {
            loginfolive('直播监听未启动，无法执行手动检查');
            return;
        }
        loginfolive('执行手动直播状态检查...');
        await this.checkForLiveStatusChanges();
    }
    async getUserLiveStatus(mid) {
        const liveUsers = await this.getLiveUsers();
        if (liveUsers === null) {
            return null;
        }
        return liveUsers.find((user) => user.mid === mid) || null;
    }
    async isUserLive(mid) {
        const liveUsers = await this.getLiveUsers();
        if (liveUsers === null) {
            return null;
        }
        return liveUsers.some((user) => user.mid === mid);
    }
}
