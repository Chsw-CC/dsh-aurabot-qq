import { decode } from "../../../../utils/entities.js";
import { parseAvatar } from "../../../../utils/utils.js";
export const parseSelfStatus = (message, selfId) => {
    if (!message.startsWith('"'))
        return undefined;
    const fields = message.slice(1).split('>');
    if (fields.length < 12 || fields[3] !== "'1")
        return undefined;
    const uid = fields[8];
    if (!uid || uid.toLowerCase() !== selfId.toLowerCase())
        return undefined;
    if (!fields[1] || !fields[2])
        return undefined;
    return {
        timestamp: Number(fields[0]) || 0,
        avatar: parseAvatar(fields[1]),
        username: decode(fields[2]),
        uid,
        color: fields[5] || '',
        room: (fields[11] || '').split("'")[0],
    };
};
