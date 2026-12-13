import { mailboxMessage } from "./messages/system/mailbox/MailboxMessage.js";
import { broadcastMessage } from "./messages/chat/BroadcastMessage.js";
import { broadcastAck } from "./messages/system/ack/BroadcastAck.js";
import { MessageDeleted } from "./messages/chat/MessageDeleted.js";
import { privateMessage } from "./messages/chat/PrivateMessage.js";
import { memberUpdate } from "./messages/room/MemberUpdate.js";
import { publicMessage } from "./messages/chat/PublicMessage.js";
import { bulkDataPacket } from "./messages/system/room/BulkDataPacket.js";
import { musicMessage } from "./messages/chat/MusicMessage.js";
import { parseMediaWhitelistList, parseMediaWhitelistEvent, } from "./messages/admin/manage/MediaWhitelist.js";
import { parseRoomRestriction, parseMuteList, parseMuteEvent, parseBlacklistList, parseBlacklistEvent, } from "./messages/admin/manage/RoomRestriction.js";
import { bankCallback } from "./messages/system/consume/BankCallback.js";
import { manyMessage } from "./messages/chat/ManyMessage.js";
import { selfMove } from "./messages/room/SelfMove.js";
import { kicked } from "./messages/room/Kicked.js";
import { music } from "./messages/media/Music.js";
import { stock } from "./messages/system/consume/Stock.js";
import { parseSelfStatus } from "./messages/user/profile/SelfStatus.js";
export const decoder = async (bot, msg) => {
    const len = {};
    len.manyMessage = manyMessage(msg, bot);
    const bulkData = await bulkDataPacket(msg, bot);
    len.userlist = bulkData?.userList;
    len.roomState = bulkData && 'roomState' in bulkData ? bulkData.roomState : undefined;
    len.selfStatus = parseSelfStatus(msg, bot.selfId);
    len.publicMessage = len.selfStatus ? undefined : publicMessage(msg);
    len.privateMessage = privateMessage(msg);
    len.memberUpdate = len.selfStatus ? undefined : memberUpdate(msg);
    len.music = music(msg);
    len.bankCallback = bankCallback(msg, bot);
    len.selfMove = selfMove(msg);
    len.kicked = kicked(msg);
    len.mailboxMessage = mailboxMessage(msg);
    len.musicMessage = musicMessage(msg);
    len.stock = stock(msg, bot);
    len.messageDeleted = MessageDeleted(bot, msg);
    len.broadcastMessage = broadcastMessage(msg);
    len.broadcastAck = broadcastAck(msg);
    len.mediaWhitelistList = parseMediaWhitelistList(msg);
    len.mediaWhitelistEvent = parseMediaWhitelistEvent(msg);
    len.roomRestriction = parseRoomRestriction(msg);
    len.muteList = parseMuteList(msg);
    len.muteEvent = parseMuteEvent(msg);
    len.blacklistList = parseBlacklistList(msg);
    len.blacklistEvent = parseBlacklistEvent(msg);
    const newObj = {};
    for (const key in len) {
        if ((len[key] === 0 || len[key] === false || len[key]) &&
            len[key].toString().replace(/(^\s*)|(\s*$)/g, '') !== '') {
            if (key === 'manyMessage' || key === 'selfStatus') {
                newObj[key] = len[key];
            }
            else if (len[key].uid) {
                let uid = bot.ctx.config.uid;
                if (len[key].uid !== uid) {
                    newObj[key] = len[key];
                }
            }
            else {
                newObj[key] = len[key];
            }
        }
    }
    return newObj;
};
