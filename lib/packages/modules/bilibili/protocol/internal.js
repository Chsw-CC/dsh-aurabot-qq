import { UserAPI } from "./apis/user.js";
import { LiveAPI } from "./apis/live.js";
import { SearchAPI } from "./apis/search.js";
import { DynamicAPI } from "./apis/dynamic.js";
import { LiveRoomAPI } from "./apis/liveRoom.js";
import { logInfo } from "./support.js";
import { LiveWebSocketManager } from "./apis/liveWebSocket.js";
import { VideoAPI } from "./apis/video.js";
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
            ctx.emit('bilibili/live-chat', data);
        });
        this.liveWebSocketManager.setLiveRoomAPI(this.liveRoomAPI);
        this.videoAPI = new VideoAPI(bot);
        this.commentAPI = bot.comments;
        bot.addCleanup(() => {
            this.commentAPI.stopPolling();
        });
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
    async followUser(uid) {
        return this.userAPI.followUser(uid);
    }
    async unfollowUser(uid) {
        return this.userAPI.unfollowUser(uid);
    }
    async getFollowedUsers(maxPages) {
        return this.userAPI.getFollowedUsers(maxPages);
    }
    async getUserInfo(uid) {
        return this.userAPI.getUserInfo(uid);
    }
    async isFollowing(uid) {
        return this.userAPI.isFollowing(uid);
    }
    async batchCheckFollowing(uids) {
        return this.userAPI.batchCheckFollowing(uids);
    }
    async getPersonalDynamics(uid, offset) {
        return this.dynamicAPI.getPersonalDynamics(uid, offset);
    }
    async getDynamicDetail(dynamicId) {
        return this.dynamicAPI.getDynamicDetail(dynamicId);
    }
    async getAllFollowedDynamics(offset, updateBaseline) {
        return this.dynamicAPI.getAllFollowedDynamics(offset, updateBaseline);
    }
    startDynamicPolling(interval = 30000) {
        this.dynamicAPI.startDynamicPolling(interval);
    }
    stopDynamicPolling() {
        this.dynamicAPI.stopDynamicPolling();
    }
    isPollingActive() {
        return this.dynamicAPI.isPollingActive();
    }
    setPollInterval(interval) {
        this.dynamicAPI.setPollInterval(interval);
    }
    getCurrentBaseline() {
        return this.dynamicAPI.getCurrentBaseline();
    }
    setBaseline(baseline) {
        this.dynamicAPI.setBaseline(baseline);
    }
    async comprehensiveSearch(keyword) {
        return this.searchAPI.comprehensiveSearch(keyword);
    }
    async searchUsers(keyword, options) {
        return this.searchAPI.searchUsers(keyword, options);
    }
    async searchVideos(keyword, options) {
        return this.searchAPI.searchVideos(keyword, options);
    }
    async searchLive(keyword, options) {
        return this.searchAPI.searchLive(keyword, options);
    }
    async searchArticles(keyword, options) {
        return this.searchAPI.searchArticles(keyword, options);
    }
    async searchUsersByName(username, exactMatch) {
        return this.searchAPI.searchUsersByName(username, exactMatch);
    }
    async searchUpUsers(keyword, options) {
        return this.searchAPI.searchUpUsers(keyword, options);
    }
    async getLiveUsers() {
        return this.liveAPI.getLiveUsers();
    }
    startLivePolling(interval = 30000) {
        this.liveAPI.startLivePolling(interval);
    }
    stopLivePolling() {
        this.liveAPI.stopLivePolling();
    }
    isLivePollingActive() {
        return this.liveAPI.isPollingActive();
    }
    setLivePollInterval(interval) {
        this.liveAPI.setPollInterval(interval);
    }
    getCurrentLiveUsersSummary() {
        return this.liveAPI.getCurrentLiveUsersSummary();
    }
    async manualLiveCheck() {
        return this.liveAPI.manualCheck();
    }
    async getUserLiveStatus(mid) {
        return this.liveAPI.getUserLiveStatus(mid);
    }
    async isUserLive(mid) {
        return this.liveAPI.isUserLive(mid);
    }
    async enterLiveRoom(roomId) {
        return this.liveWebSocketManager.enterRoom(roomId);
    }
    async leaveLiveRoom() {
        return this.liveWebSocketManager.leaveRoom();
    }
    getCurrentLiveRoomId() {
        return this.liveWebSocketManager.getCurrentRoomId();
    }
    isConnectedToLiveRoom() {
        return this.liveWebSocketManager.isConnectedToRoom();
    }
    async getVideoInfo(bvid) {
        return this.videoAPI.getVideoInfo(bvid);
    }
    async getVideoConclusion(bvid, cid, up_mid) {
        return this.videoAPI.getVideoConclusion(bvid, cid, up_mid);
    }
    async parseExternalUrl(url, accessKey) {
        return this.videoAPI.parseExternalUrl(url, accessKey);
    }
    async getWbiSignature(params) {
        return this.bot.http.getWbiSignature(params);
    }
}
