import { parseAvatar } from "../../../../utils/utils.js";
export const parseSelfInfo = (message) => {
    if (!message.startsWith('$?')) {
        return null;
    }
    const parts = message.substring(3).split('"');
    if (parts.length >= 14) {
        const offset = parts[0] === '' ? 1 : 0;
        return {
            username: parts[offset] || '',
            email: (parts[offset + 1] || '').trim(),
            lastName: parts[offset + 2] || '',
            firstName: parts[offset + 3] || '',
            birthday: parts[offset + 4] || '',
            onlineStatus: parts[offset + 5] || '',
            address: parts[offset + 6] || '',
            personalWebsite: parts[offset + 7] || '',
            hobbies: parts[offset + 8] || '',
            friends: parts[offset + 9] || '',
            uid: parts[offset + 14] || '',
            avatar: parseAvatar(parts[offset + 13] || ''),
            currentRoom: parts[offset + 15] || '',
            phone: parts[parts.length - 1].split('<')[0],
        };
    }
    return null;
};
