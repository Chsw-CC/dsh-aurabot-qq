import { mailboxMessage } from './messages/system/mailbox/MailboxMessage.mjs';
import { broadcastMessage } from './messages/chat/BroadcastMessage.mjs';
import { broadcastAck } from './messages/system/ack/BroadcastAck.mjs';
import { MessageDeleted } from './messages/chat/MessageDeleted.mjs';
import { privateMessage } from './messages/chat/PrivateMessage.mjs';
import { memberUpdate } from './messages/room/MemberUpdate.mjs';
import { publicMessage } from './messages/chat/PublicMessage.mjs';
import { bulkDataPacket } from './messages/system/room/BulkDataPacket.mjs';
import { musicMessage } from './messages/chat/MusicMessage.mjs';
import { parseMediaWhitelistList, parseMediaWhitelistEvent } from './messages/admin/manage/MediaWhitelist.mjs';
import { parseRoomRestriction, parseMuteList, parseMuteEvent, parseBlacklistList, parseBlacklistEvent } from './messages/admin/manage/RoomRestriction.mjs';
import { bankCallback } from './messages/system/consume/BankCallback.mjs';
import { manyMessage } from './messages/chat/ManyMessage.mjs';
import { selfMove } from './messages/room/SelfMove.mjs';
import { kicked } from './messages/room/Kicked.mjs';
import { music } from './messages/media/Music.mjs';
import { stock } from './messages/system/consume/Stock.mjs';
import { parseSelfStatus } from './messages/user/profile/SelfStatus.mjs';
export const decoder = async (bot, msg) => {
    const len = {};
    len.manyMessage = manyMessage(msg, bot);
    const bulkData = await bulkDataPacket(msg, bot);
    len.userlist = bulkData?.userList;
    len.roomState = bulkData?.roomState;
    len.selfStatus = parseSelfStatus(msg, bot.selfId);
    len.publicMessage = len.selfStatus ? undefined : publicMessage(msg);
    len.privateMessage = privateMessage(msg);
    len.memberUpdate = len.selfStatus ? undefined : memberUpdate(msg);
    // len.switchRoom = switchRoom(msg);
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
        // 如果对象属性的值不为空，就保存该属性（如果属性的值为0 false，保存该属性。如果属性的值全部是空格，属于为空。）
        if ((len[key] === 0 || len[key] === false || len[key]) && len[key].toString().replace(/(^\s*)|(\s*$)/g, '') !== '') {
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
