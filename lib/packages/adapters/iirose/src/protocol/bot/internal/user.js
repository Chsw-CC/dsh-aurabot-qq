import { internalMethods } from "./base.js";
import { IIROSE_WSsend } from "../../utils/ws/index.js";
import { findUserIdByName, readJsonData, writeWJ } from "../../utils/utils.js";
import Like from "../../encoder/user/like/Like.js";
import Dislike from "../../encoder/user/like/Dislike.js";
import Follow from "../../encoder/user/follow/Follow.js";
import Unfollow from "../../encoder/user/follow/Unfollow.js";
import { gradeUser, cancelGradeUser } from "../../encoder/user/grade.js";
import getUserMomentsByUidFunction from "../../encoder/user/moments/getUserMomentsByUid.js";
import getSelfInfoFunction from "../../encoder/user/profile/getSelfInfo.js";
import updateSelfInfoFunction from "../../encoder/user/profile/updateSelfInfo.js";
import getUserProfileByNameFunction from "../../encoder/user/profile/getUserProfileByName.js";
import { getFollowAndFansPacket, parseFollowAndFans, } from "../../encoder/user/follow/followList.js";
import { parseGradeUserCallback } from "../../decoder/messages/user/grade/GradeUserCallback.js";
import { parseUserMoments } from "../../decoder/messages/user/moments/UserMoments.js";
import { parseSelfInfo } from "../../decoder/messages/user/profile/SelfInfo.js";
import { parseUserProfileByName } from "../../decoder/messages/user/profile/UserProfileByName.js";
import { parseFullUserProfileByName } from "../../decoder/messages/user/profile/FullUserProfileByName.js";
export const userMethods = internalMethods({
    sendLike(uid, message) {
        const data = message ? Like(uid, message) : Like(uid);
        IIROSE_WSsend(this.bot, data);
    },
    sendDislike(uid, message) {
        const data = message ? Dislike(uid, message) : Dislike(uid);
        IIROSE_WSsend(this.bot, data);
    },
    followUser(uid) {
        IIROSE_WSsend(this.bot, Follow(uid));
    },
    unfollowUser(uid) {
        IIROSE_WSsend(this.bot, Unfollow(uid));
    },
    async gradeUser(uid, score) {
        const response = await this.bot.sendAndWaitForResponse(gradeUser(uid, score), '|_', true);
        if (response) {
            return parseGradeUserCallback(response);
        }
        return null;
    },
    async cancelGradeUser(uid) {
        const response = await this.bot.sendAndWaitForResponse(cancelGradeUser(uid), '|_', true);
        return response === '|_0';
    },
    async getUserMomentsByUid(uid) {
        const response = await this.bot.sendAndWaitForResponse(getUserMomentsByUidFunction(uid), ':*', true);
        if (response) {
            return parseUserMoments(response);
        }
        return null;
    },
    async getUserByName(name) {
        const userId = await findUserIdByName(this.bot, name);
        if (userId) {
            return this.bot.getUser(userId);
        }
        return undefined;
    },
    async getUserListFile() {
        return await readJsonData(this.bot, 'wsdata/userlist.json');
    },
    async getFollowList(uid) {
        const response = await this.bot.sendAndWaitForResponse(getFollowAndFansPacket(uid), '|^', true);
        if (response) {
            return parseFollowAndFans(response);
        }
        return null;
    },
    async getSelfInfo() {
        const response = await this.bot.sendAndWaitForResponse(getSelfInfoFunction(), '$?', true);
        if (!response)
            return null;
        const info = parseSelfInfo(response);
        if (!info)
            return null;
        const username = this.bot.wsClient?.loginObj?.n || this.bot.config.usename;
        this.bot.user.name = username || this.bot.user.name;
        this.bot.user.avatar = info.avatar || this.bot.user.avatar;
        if (info.uid) {
            this.bot.selfId = info.uid;
            this.bot.userId = info.uid;
        }
        const userlist = await readJsonData(this.bot, 'wsdata/userlist.json');
        if (Array.isArray(userlist)) {
            const index = userlist.findIndex((user) => user?.uid === info.uid);
            const selfEntry = {
                avatar: info.avatar,
                username: username || info.username || '',
                color: index >= 0 ? userlist[index].color : this.bot.config.color,
                room: index >= 0
                    ? userlist[index].room
                    : this.bot.wsClient?.loginObj?.r || this.bot.config.roomId,
                uid: info.uid,
            };
            if (index >= 0) {
                userlist[index] = selfEntry;
            }
            else {
                userlist.push(selfEntry);
            }
            await writeWJ(this.bot, 'wsdata/userlist.json', userlist);
        }
        this.bot.logInfo('机器人自身信息已更新', { username, avatar: info.avatar, uid: info.uid });
        return info;
    },
    async updateSelfInfo(profileData) {
        const response = await this.bot.sendAndWaitForResponse(updateSelfInfoFunction(profileData), '$#', true);
        return response === '$#';
    },
    async getUserProfileByName(username) {
        const response = await this.bot.sendAndWaitForResponse(getUserProfileByNameFunction(username), '+', true);
        if (response) {
            return parseUserProfileByName(response, this.bot, username);
        }
        return null;
    },
    async getFullUserProfileByName(username) {
        const response = await this.bot.sendAndWaitForResponse(getUserProfileByNameFunction(username), '+', true);
        if (response) {
            return parseFullUserProfileByName(response, this.bot, username);
        }
        return null;
    },
});
