import { decode } from "../../../utils/entities.js";
import { parseAvatar } from "../../../utils/utils.js";
export class PublicMessage {
    timestamp;
    avatar;
    username;
    message;
    color;
    uid;
    title;
    messageId;
    replyMessage;
    constructor(data) {
        this.timestamp = data.timestamp;
        this.avatar = data.avatar;
        this.username = data.username;
        this.message = data.message;
        this.color = data.color;
        this.uid = data.uid;
        this.title = data.title;
        this.messageId = data.messageId;
        this.replyMessage = data.replyMessage;
    }
}
export const replyMsg = (msg) => {
    if (!msg.includes(' (_hr) ')) {
        return [msg, null];
    }
    const parts = msg.split(' (hr_) ');
    const newMsg = parts.pop();
    const replies = [];
    for (const part of parts) {
        const quoteParts = part.split(' (_hr) ');
        if (quoteParts.length === 2) {
            const [message, authorPart] = quoteParts;
            const authorMatch = authorPart.match(/(.*)_(\d+)$/);
            if (authorMatch) {
                const [, username, time] = authorMatch;
                replies.push({
                    message: decode(message),
                    username: decode(username.trim()),
                    time: Number(time),
                });
            }
        }
    }
    return [newMsg, replies.length > 0 ? replies : null];
};
export const publicMessage = (input) => {
    if (input.substring(0, 1) !== '"')
        return null;
    const message = input.substring(1);
    if (message.indexOf('<') === -1) {
        const tmp = message.split('>');
        if (tmp.length === 11) {
            if (/^\d+$/.test(tmp[0])) {
                const [message, reply] = replyMsg(tmp[3]);
                if (message.startsWith('m__4@')) {
                    return null;
                }
                const msg = {
                    timestamp: Number(tmp[0]),
                    avatar: parseAvatar(tmp[1]),
                    username: decode(tmp[2]),
                    message: decode(message),
                    color: tmp[5],
                    uid: tmp[8],
                    title: tmp[9] === "'108" ? '花瓣' : tmp[9],
                    messageId: tmp[10],
                    replyMessage: reply,
                };
                return new PublicMessage(msg);
            }
        }
    }
};
