import { decode } from '../../../utils/entities.mjs';
import { parseAvatar } from '../../../utils/utils.mjs';
import { replyMsg } from './PublicMessage.mjs';
export class PrivateMessage {
    timestamp;
    uid;
    username;
    avatar;
    message;
    color;
    messageId;
    replyMessage;
    constructor(data) {
        this.timestamp = data.timestamp;
        this.uid = data.uid;
        this.username = data.username;
        this.avatar = data.avatar;
        this.message = data.message;
        this.color = data.color;
        this.messageId = data.messageId;
        this.replyMessage = data.replyMessage;
    }
}
/**
 * 解析私聊消息
 * @param message 消息
 * @returns {PrivateMessage | null}
 */
export const privateMessage = (message) => {
    if (message.substring(0, 2) === '""') {
        const item = message.substring(2).split('<');
        for (const msg of item) {
            const tmp = msg.split('>');
            if (tmp.length === 11) {
                if (/^\d+$/.test(tmp[0])) {
                    const [realMessage, reply] = replyMsg(tmp[4]);
                    const msg = new PrivateMessage({
                        timestamp: Number(tmp[0]),
                        uid: tmp[1],
                        username: decode(tmp[2]),
                        avatar: parseAvatar(tmp[3]),
                        message: decode(realMessage),
                        color: tmp[5],
                        messageId: tmp[10],
                        replyMessage: reply,
                    });
                    // PrivateMessage
                    return msg;
                }
            }
        }
        return null;
    }
};
