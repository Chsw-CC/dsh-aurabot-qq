import { parseAvatar } from "../../../utils/utils.js";
import { decode } from "../../../utils/entities.js";
export const getFollowAndFansPacket = (uid) => {
    return `+^${uid}`;
};
export const parseFollowAndFans = (data) => {
    if (!data.startsWith('|^')) {
        return null;
    }
    if (data === '|^"<"<') {
        return { following: [], fans: [] };
    }
    const parts = data.split('<');
    if (parts.length < 2)
        return { following: [], fans: [] };
    const allNamesRaw = parts[0];
    const allAvatarsRaw = parts[1];
    const namesPayload = allNamesRaw.substring(2);
    const [followingNamesRaw, fanNamesRaw] = namesPayload.split('"');
    const followingNames = followingNamesRaw.split("'").filter(Boolean);
    const fanNames = fanNamesRaw.split("'").filter(Boolean);
    const [followingAvatarsRaw, fanAvatarsRaw] = allAvatarsRaw.split('"');
    const followingAvatars = followingAvatarsRaw.split("'").filter(Boolean);
    const fanAvatars = fanAvatarsRaw.split("'").filter(Boolean);
    const following = followingNames.map((name, i) => ({
        name: decode(name),
        avatar: parseAvatar(decode(followingAvatars[i] || '')),
    }));
    const fans = fanNames.map((name, i) => ({
        name: decode(name),
        avatar: parseAvatar(decode(fanAvatars[i] || '')),
    }));
    return { following, fans };
};
