import { internalMethods } from "./base.js";
import { IIROSE_WSsend, sendAndWaitForResponsePrefixes } from "../../utils/ws/index.js";
import { formatDuration } from "../../utils/utils.js";
import kickFunction from "../../encoder/admin/manage/kick.js";
import { maxUserQuery, maxUserSet, maxUserReset } from "../../encoder/admin/manage/setMaxUser.js";
import { maxGuestQuery, maxGuestSet, maxGuestReset, } from "../../encoder/admin/manage/setMaxGuest.js";
import { minImpressionQuery, minImpressionSet, minImpressionReset, } from "../../encoder/admin/manage/setMinImpression.js";
import whiteListFunction from "../../encoder/admin/manage/whiteList.js";
import { mediaWhitelistQuery, mediaWhitelistAdd, mediaWhitelistRemove, mediaWhitelistClear, } from "../../encoder/admin/manage/mediaWhitelist.js";
import { setSpeechRestriction, setMusicRestriction, setBothRestrictions, } from "../../encoder/admin/manage/roomRestriction.js";
import muteFunction, { muteList as muteListFunction, unmute as unmuteFunction, clearMuteList as clearMuteListFunction, } from "../../encoder/admin/manage/mute.js";
import blackListFunction, { blackListQuery, blackListRemove, blackListClear, } from "../../encoder/admin/manage/blackList.js";
import { parseMediaWhitelistList, MEDIA_WHITELIST_LIST_PREFIX, MEDIA_WHITELIST_ADD_ACK_PREFIXES, MEDIA_WHITELIST_REMOVE_ACK_PREFIXES, MEDIA_WHITELIST_CLEAR_ACK_PREFIXES, } from "../../decoder/messages/admin/manage/MediaWhitelist.js";
import { parseMuteList, parseBlacklistList, isRoomRestrictionAck, SPEECH_RESTRICTION_PREFIX, MUSIC_RESTRICTION_PREFIX, BOTH_RESTRICTION_PREFIX, MUTE_LIST_PREFIX, MUTE_ADD_ACK_PREFIXES, MUTE_REMOVE_ACK_PREFIXES, MUTE_CLEAR_ACK_PREFIXES, BLACKLIST_LIST_PREFIX, BLACKLIST_ADD_ACK_PREFIXES, BLACKLIST_REMOVE_ACK_PREFIXES, BLACKLIST_CLEAR_ACK_PREFIXES, } from "../../decoder/messages/admin/manage/RoomRestriction.js";
import { parseMaxUserLimit, parseMaxGuestLimit, parseMinImpressionLimit, MAX_USER_QUERY_PREFIX, MAX_USER_SET_ACK_PREFIX, MAX_GUEST_QUERY_PREFIX, MAX_GUEST_SET_ACK_PREFIX, MIN_IMPRESSION_QUERY_PREFIX, MIN_IMPRESSION_SET_ACK_PREFIX, } from "../../decoder/messages/admin/manage/RoomLimit.js";
const isAckSuccess = (response) => response !== null && !response.startsWith('_~m');
export const adminMethods = internalMethods({
    kick(kickData) {
        IIROSE_WSsend(this.bot, kickFunction(kickData.username));
    },
    setMaxUser(setMaxUser) {
        setMaxUser && setMaxUser.hasOwnProperty('maxMember')
            ? IIROSE_WSsend(this.bot, maxUserSet(setMaxUser.maxMember))
            : IIROSE_WSsend(this.bot, maxUserReset());
    },
    async getRoomMaxUsers() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, maxUserQuery(), [
            MAX_USER_QUERY_PREFIX,
        ]);
        if (response === null) {
            this.bot.loggerWarn('查询房间人数上限未收到 am6 回执，上限未知。请确认连接状态及账号在目标房间的管理权限。');
            return null;
        }
        return parseMaxUserLimit(response)?.limit ?? null;
    },
    async setRoomMaxUsers(count) {
        const payload = count == null ? maxUserReset() : maxUserSet(count);
        const response = await sendAndWaitForResponsePrefixes(this.bot, payload, [
            MAX_USER_SET_ACK_PREFIX,
        ]);
        return response !== null;
    },
    async getRoomMaxGuests() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, maxGuestQuery(), [
            MAX_GUEST_QUERY_PREFIX,
        ]);
        return parseMaxGuestLimit(response ?? '')?.limit ?? null;
    },
    async setRoomMaxGuests(count) {
        const payload = count == null ? maxGuestReset() : maxGuestSet(count);
        const response = await sendAndWaitForResponsePrefixes(this.bot, payload, [
            MAX_GUEST_SET_ACK_PREFIX,
        ]);
        return response !== null;
    },
    async getRoomMinImpression() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, minImpressionQuery(), [
            MIN_IMPRESSION_QUERY_PREFIX,
        ]);
        return parseMinImpressionLimit(response ?? '')?.limit ?? null;
    },
    async setRoomMinImpression(score) {
        const payload = score == null ? minImpressionReset() : minImpressionSet(score);
        const response = await sendAndWaitForResponsePrefixes(this.bot, payload, [
            MIN_IMPRESSION_SET_ACK_PREFIX,
        ]);
        return response !== null;
    },
    whiteList(whiteList) {
        const time = formatDuration(whiteList.time);
        whiteList && whiteList.hasOwnProperty('intro')
            ? IIROSE_WSsend(this.bot, whiteListFunction(whiteList.username, time, whiteList.intro))
            : IIROSE_WSsend(this.bot, whiteListFunction(whiteList.username, time));
    },
    async getMediaWhitelist() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaWhitelistQuery(), [
            MEDIA_WHITELIST_LIST_PREFIX,
        ]);
        if (!response)
            return null;
        return parseMediaWhitelistList(response) ?? [];
    },
    async addMediaWhitelist(username, duration, intro) {
        const time = formatDuration(duration);
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaWhitelistAdd(username, time, intro), MEDIA_WHITELIST_ADD_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async removeMediaWhitelist(uid) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaWhitelistRemove(uid), MEDIA_WHITELIST_REMOVE_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async clearMediaWhitelist() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaWhitelistClear(), MEDIA_WHITELIST_CLEAR_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async setRoomSpeechLevel(level) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, setSpeechRestriction(level), [
            SPEECH_RESTRICTION_PREFIX,
        ]);
        return isRoomRestrictionAck(response ?? '', 'speech', level);
    },
    async setRoomMusicLevel(level) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, setMusicRestriction(level), [
            MUSIC_RESTRICTION_PREFIX,
        ]);
        return isRoomRestrictionAck(response ?? '', 'music', level);
    },
    async setRoomBothLevel(level) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, setBothRestrictions(level), [
            BOTH_RESTRICTION_PREFIX,
        ]);
        return isRoomRestrictionAck(response ?? '', 'both', level);
    },
    async getMuteList() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, muteListFunction(), [
            MUTE_LIST_PREFIX,
        ]);
        if (!response)
            return null;
        return parseMuteList(response) ?? [];
    },
    async muteUser(type, username, duration, intro) {
        const time = formatDuration(duration);
        const response = await sendAndWaitForResponsePrefixes(this.bot, muteFunction(type, username, time, intro), MUTE_ADD_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async unmuteUser(uid) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, unmuteFunction(uid), MUTE_REMOVE_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async clearMuteList() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, clearMuteListFunction(), MUTE_CLEAR_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async getBlacklist() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, blackListQuery(), [
            BLACKLIST_LIST_PREFIX,
        ]);
        if (!response)
            return null;
        return parseBlacklistList(response) ?? [];
    },
    async addBlacklist(username, duration, intro) {
        const time = formatDuration(duration);
        const response = await sendAndWaitForResponsePrefixes(this.bot, blackListFunction(username, time, intro), BLACKLIST_ADD_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async removeBlacklist(uid) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, blackListRemove(uid), BLACKLIST_REMOVE_ACK_PREFIXES);
        return isAckSuccess(response);
    },
    async clearBlacklist() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, blackListClear(), BLACKLIST_CLEAR_ACK_PREFIXES);
        return isAckSuccess(response);
    },
});
