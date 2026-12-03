import { UserAPI } from './apis/user.mjs';
import { LiveAPI } from './apis/live.mjs';
import { SearchAPI } from './apis/search.mjs';
import { DynamicAPI } from './apis/dynamic.mjs';
import { LiveRoomAPI } from './apis/liveRoom.mjs';
import { logInfo } from './support.mjs';
import { LiveWebSocketManager } from './apis/liveWebSocket.mjs';
import { VideoAPI } from './apis/video.mjs';
export class Internal {
    bot;
    ctx;
    dynamicAPI;
    userAPI;
    searchAPI;
    liveAPI;
    liveRoomAPI;
    liveWebSocketManager;
    videoAPI;
    commentAPI;
    constructor(bot, ctx) {
        this.bot = bot;
        this.ctx = ctx;
        this.dynamicAPI = new DynamicAPI(bot, ctx);
        this.userAPI = new UserAPI(bot);
        this.searchAPI = new SearchAPI(bot);
        this.liveAPI = new LiveAPI(bot, ctx);
        this.liveRoomAPI = new LiveRoomAPI(bot);
        this.liveWebSocketManager = new LiveWebSocketManager(bot, (data) => {
            // 发送 bilibili/live-chat 事件
            ctx.emit('bilibili/live-chat', data);
        });
        // 设置 LiveRoomAPI 实例到 WebSocket 管理器
        this.liveWebSocketManager.setLiveRoomAPI(this.liveRoomAPI);
        // 初始化 VideoAPI
        this.videoAPI = new VideoAPI(bot);
        this.commentAPI = bot.comments;
        bot.addCleanup(() => {
            this.commentAPI.stopPolling();
        });
        // 添加清理函数，确保插件停用时正确关闭WebSocket连接
        bot.addCleanup(() => {
            if (this.liveWebSocketManager) {
                logInfo(`插件停用，清理直播间WebSocket连接`);
                this.liveWebSocketManager.dispose?.();
            }
        });
    }
    startCommentPolling(interval = 30000) {
        this.commentAPI.startPolling(interval);
    }
    stopCommentPolling() {
        this.commentAPI.stopPolling();
    }
    isCommentPollingActive() {
        return this.commentAPI.isPollingActive();
    }
    async sendComment(channelId, content, target, mentions = []) {
        return this.commentAPI.sendComment(channelId, content, target, mentions);
    }
    // #region 用户关注相关API
    /**
     * 关注指定 UP 主
     * @param uid UP 主的 UID
     * @returns Promise<boolean> 是否成功关注
     */
    async followUser(uid) {
        return this.userAPI.followUser(uid);
    }
    /**
     * 取消关注指定 UP 主
     * @param uid UP 主的 UID
     * @returns Promise<boolean> 是否成功取消关注
     */
    async unfollowUser(uid) {
        return this.userAPI.unfollowUser(uid);
    }
    /**
     * 获取关注的用户列表
     * @param maxPages 最大页数，默认10页
     * @returns Promise<FollowingUser[]> 关注的用户列表
     */
    async getFollowedUsers(maxPages) {
        return this.userAPI.getFollowedUsers(maxPages);
    }
    /**
     * 获取用户信息
     * @param uid 用户UID
     * @returns Promise<any> 用户信息
     */
    async getUserInfo(uid) {
        return this.userAPI.getUserInfo(uid);
    }
    /**
     * 检查是否关注了指定用户
     * @param uid 用户UID
     * @returns Promise<boolean> 是否已关注
     */
    async isFollowing(uid) {
        return this.userAPI.isFollowing(uid);
    }
    /**
     * 批量检查关注状态
     * @param uids 用户UID列表
     * @returns Promise<Record<string, boolean>> UID到关注状态的映射
     */
    async batchCheckFollowing(uids) {
        return this.userAPI.batchCheckFollowing(uids);
    }
    // #region 动态相关API
    /**
     * 获取指定 UP 主的动态
     * @param uid UP 主的 UID
     * @param offset 分页偏移量
     * @returns Promise<DynamicItem[]> 指定 UP 主的动态列表
     */
    async getPersonalDynamics(uid, offset) {
        return this.dynamicAPI.getPersonalDynamics(uid, offset);
    }
    /**
     * 获取动态详情
     * @param dynamicId 动态 ID
     * @returns Promise<DynamicItem | null> 动态详情
     */
    async getDynamicDetail(dynamicId) {
        return this.dynamicAPI.getDynamicDetail(dynamicId);
    }
    /**
     * 获取所有关注的 UP 主的动态
     * @param offset 分页偏移量
     * @param updateBaseline 更新基线
     * @returns Promise<DynamicItem[]> 所有关注的 UP 主的动态列表
     */
    async getAllFollowedDynamics(offset, updateBaseline) {
        return this.dynamicAPI.getAllFollowedDynamics(offset, updateBaseline);
    }
    // #region 动态监听相关API
    /**
     * 开始监听动态更新
     * @param interval 轮询间隔（毫秒），默认30秒
     */
    startDynamicPolling(interval = 30000) {
        this.dynamicAPI.startDynamicPolling(interval);
    }
    /**
     * 停止监听动态更新
     */
    stopDynamicPolling() {
        this.dynamicAPI.stopDynamicPolling();
    }
    /**
     * 获取监听状态
     */
    isPollingActive() {
        return this.dynamicAPI.isPollingActive();
    }
    /**
     * 设置轮询间隔
     */
    setPollInterval(interval) {
        this.dynamicAPI.setPollInterval(interval);
    }
    /**
     * 获取当前基线
     */
    getCurrentBaseline() {
        return this.dynamicAPI.getCurrentBaseline();
    }
    /**
     * 设置基线
     */
    setBaseline(baseline) {
        this.dynamicAPI.setBaseline(baseline);
    }
    // #region 搜索相关API
    /**
     * 综合搜索
     * @param keyword 搜索关键词
     * @returns Promise<ComprehensiveSearchResponse | null> 搜索结果
     */
    async comprehensiveSearch(keyword) {
        return this.searchAPI.comprehensiveSearch(keyword);
    }
    /**
     * 搜索用户
     * @param keyword 搜索关键词
     * @param options 搜索选项
     * @returns Promise<SearchUser[]> 用户搜索结果
     */
    async searchUsers(keyword, options) {
        return this.searchAPI.searchUsers(keyword, options);
    }
    /**
     * 搜索视频
     * @param keyword 搜索关键词
     * @param options 搜索选项
     * @returns Promise<SearchVideo[]> 视频搜索结果
     */
    async searchVideos(keyword, options) {
        return this.searchAPI.searchVideos(keyword, options);
    }
    /**
     * 搜索直播间和主播
     * @param keyword 搜索关键词
     * @param options 搜索选项
     * @returns Promise<{liveRooms: SearchLiveRoom[], liveUsers: SearchLiveUser[]}> 直播搜索结果
     */
    async searchLive(keyword, options) {
        return this.searchAPI.searchLive(keyword, options);
    }
    /**
     * 搜索专栏
     * @param keyword 搜索关键词
     * @param options 搜索选项
     * @returns Promise<SearchArticle[]> 专栏搜索结果
     */
    async searchArticles(keyword, options) {
        return this.searchAPI.searchArticles(keyword, options);
    }
    /**
     * 根据用户名搜索用户
     * @param username 用户名
     * @param exactMatch 是否精确匹配
     * @returns Promise<SearchUser[]> 用户搜索结果
     */
    async searchUsersByName(username, exactMatch) {
        return this.searchAPI.searchUsersByName(username, exactMatch);
    }
    /**
     * 搜索UP主
     * @param keyword 搜索关键词
     * @param options 搜索选项
     * @returns Promise<SearchUser[]> UP主搜索结果
     */
    async searchUpUsers(keyword, options) {
        return this.searchAPI.searchUpUsers(keyword, options);
    }
    // #region 直播相关API
    /**
     * 获取当前正在直播的UP主列表
     * @returns Promise<any[]> 正在直播的UP主列表
     */
    async getLiveUsers() {
        return this.liveAPI.getLiveUsers();
    }
    /**
     * 开始监听直播状态更新
     * @param interval 轮询间隔（毫秒），默认30秒
     */
    startLivePolling(interval = 30000) {
        this.liveAPI.startLivePolling(interval);
    }
    /**
     * 停止监听直播状态更新
     */
    stopLivePolling() {
        this.liveAPI.stopLivePolling();
    }
    /**
     * 获取直播监听状态
     */
    isLivePollingActive() {
        return this.liveAPI.isPollingActive();
    }
    /**
     * 设置直播轮询间隔
     */
    setLivePollInterval(interval) {
        this.liveAPI.setPollInterval(interval);
    }
    /**
     * 获取当前直播用户摘要（用于调试）
     */
    getCurrentLiveUsersSummary() {
        return this.liveAPI.getCurrentLiveUsersSummary();
    }
    /**
     * 手动触发一次直播状态检查
     */
    async manualLiveCheck() {
        return this.liveAPI.manualCheck();
    }
    /**
     * 获取指定UP主的直播状态
     */
    async getUserLiveStatus(mid) {
        return this.liveAPI.getUserLiveStatus(mid);
    }
    /**
     * 检查指定UP主是否正在直播
     */
    async isUserLive(mid) {
        return this.liveAPI.isUserLive(mid);
    }
    // #region 直播间弹幕相关API
    /**
     * 进入指定直播间
     * @param roomId 直播间ID
     */
    async enterLiveRoom(roomId) {
        return this.liveWebSocketManager.enterRoom(roomId);
    }
    /**
     * 退出当前直播间
     */
    async leaveLiveRoom() {
        return this.liveWebSocketManager.leaveRoom();
    }
    /**
     * 获取当前所在的直播间ID
     */
    getCurrentLiveRoomId() {
        return this.liveWebSocketManager.getCurrentRoomId();
    }
    /**
     * 检查是否已连接到直播间
     */
    isConnectedToLiveRoom() {
        return this.liveWebSocketManager.isConnectedToRoom();
    }
    // #region 视频信息相关API
    /**
     * 解析视频信息，获取视频aid、cid等详细信息
     * @param bvid 视频BV号
     * @returns Promise<VideoData | null> 视频详细信息
     */
    async getVideoInfo(bvid) {
        return this.videoAPI.getVideoInfo(bvid);
    }
    /**
     * 获取视频的AI总结（视频看点）
     * @param bvid 视频BV号
     * @param cid 视频CID
     * @param up_mid UP主UID
     * @returns Promise<VideoConclusionData | null> AI总结信息
     */
    async getVideoConclusion(bvid, cid, up_mid) {
        return this.videoAPI.getVideoConclusion(bvid, cid, up_mid);
    }
    /**
     * 通用解析函数，支持视频/番剧/直播/动态/专栏的链接解析
     * 调用星之阁API获取直链信息
     * @param url 需要解析的B站链接
     * @param accessKey 大会员密钥（可选）
     * @returns Promise<ExternalParseResponse | null> 解析结果
     */
    async parseExternalUrl(url, accessKey) {
        return this.videoAPI.parseExternalUrl(url, accessKey);
    }
    // #endregion
    // #region WBI 签名
    /**
     * 获取WBI签名
     * @param params 需要签名的参数
     * @returns Promise<{ w_rid: string, wts: number }> 包含 w_rid 和 wts 的签名对象
     */
    async getWbiSignature(params) {
        return this.bot.http.getWbiSignature(params);
    }
}
