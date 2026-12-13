import { parseAvatar } from "../../../utils/utils.js";
export const broadcastMessage = (msg) => {
    if (!msg.startsWith('=')) {
        return undefined;
    }
    const parts = msg.slice(1).split('>');
    if (parts.length < 8) {
        return undefined;
    }
    return {
        username: parts[0],
        message: parts[1],
        color: parts[2],
        avatar: parseAvatar(parts[5]),
        timestamp: parts[6],
        messageId: parts[7],
    };
};
