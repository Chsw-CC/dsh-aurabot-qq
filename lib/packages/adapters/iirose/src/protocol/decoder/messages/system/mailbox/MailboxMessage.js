import { decode } from "../../../../utils/entities.js";
import { parseAvatar } from "../../../../utils/utils.js";
export const mailboxMessage = (message) => {
    if (!message.startsWith('@'))
        return null;
    const parts = message.slice(2).split('<');
    for (const part of parts) {
        const tmp = part.split('>');
        if (tmp.length === 3) {
            return {
                type: 'roomNotice',
                notice: decode(tmp[0].replace(/^\*/, '')),
                background: tmp[1],
                timestamp: Number(tmp[2]),
            };
        }
        if (tmp.length === 7) {
            if (/^'\^/.test(tmp[3])) {
                return {
                    type: 'follower',
                    username: decode(tmp[0]),
                    avatar: parseAvatar(tmp[1]),
                    gender: tmp[2],
                    background: tmp[4],
                    timestamp: Number(tmp[5]),
                    color: tmp[6],
                };
            }
            else if (/^'\*/.test(tmp[3])) {
                return {
                    type: 'like',
                    username: decode(tmp[0]),
                    avatar: parseAvatar(tmp[1]),
                    gender: tmp[2],
                    background: tmp[4],
                    timestamp: Number(tmp[5]),
                    color: tmp[6],
                    message: decode(tmp[3].substring(2)),
                };
            }
            else if (/^'h/.test(tmp[3])) {
                return {
                    type: 'dislike',
                    username: decode(tmp[0]),
                    avatar: parseAvatar(tmp[1]),
                    gender: tmp[2],
                    background: tmp[4],
                    timestamp: Number(tmp[5]),
                    color: tmp[6],
                    message: decode(tmp[3].substring(2)),
                };
            }
            else if (/^'\$/.test(tmp[3])) {
                return {
                    type: 'payment',
                    username: decode(tmp[0]),
                    avatar: parseAvatar(tmp[1]),
                    gender: tmp[2],
                    money: parseInt(tmp[3].split(' ')[0].substring(1)),
                    message: decode(tmp[3].split(' ')[1] || ''),
                    background: tmp[4],
                    timestamp: Number(tmp[5]),
                    color: tmp[6],
                };
            }
        }
    }
    return null;
};
