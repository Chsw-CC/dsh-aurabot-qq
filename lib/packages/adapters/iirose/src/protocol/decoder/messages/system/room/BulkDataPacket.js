import { decode } from "../../../../utils/entities.js";
import { DEFAULT_AVATAR, normalizeRoomImageUrl, parseAvatar, writeWJ, } from "../../../../utils/utils.js";
const parseProtocolUrl = (value) => {
    if (value.startsWith('s://')) {
        return `https://${value.slice(4)}`;
    }
    if (value.startsWith('://')) {
        return `https://${value.slice(3)}`;
    }
    return value;
};
const parseRoomState = (raw) => {
    if (!raw)
        return undefined;
    const fields = raw.split('>');
    if (fields.length < 9) {
        return { raw };
    }
    const urls = fields[0].split(/\s+/);
    const audioUrl = urls[0] || '';
    const pageUrl = urls[1] || '';
    return {
        raw,
        music: {
            audioUrl: parseProtocolUrl(audioUrl.replace(/^%1/, '')),
            pageUrl: parseProtocolUrl(pageUrl),
            duration: Number(fields[1]) || 0,
            name: fields[2] || '',
            artist: (fields[3] || '').replace(/^@\d+/, ''),
            requester: fields[4] || '',
            requesterGender: fields[5] || '',
            cover: parseProtocolUrl(fields[6] || ''),
            requesterAvatar: fields[7] || '',
            position: Number(fields[8]) || 0,
            lyrics: fields[9] || '',
        },
    };
};
const ONLINE_USER_LIST_START = /^(?:https?:\/\/\S*\/|u2scenery\/|cartoon\/|anime\/|scenery\/|couple\/|female\/|male\/|s:\/\/)/i;
const isOnlineUserListPacket = (message) => message.length > 500 && message.includes('<') && ONLINE_USER_LIST_START.test(message);
const parseOnlineUserList = async (message, bot) => {
    const raw = message
        .trim()
        .replace(/^["']/, '')
        .replace(/["']+$/, '');
    const userList = [];
    for (const segment of raw.split('<')) {
        if (!segment.trim())
            continue;
        const fields = segment.split('>');
        if (fields.length < 9 || !fields[0].includes('/'))
            continue;
        userList.push({
            avatar: parseAvatar(fields[0]),
            username: decode(fields[2]),
            color: fields[3],
            room: fields[4],
            uid: fields[8],
        });
    }
    if (userList.length > 0) {
        await writeWJ(bot, 'wsdata/userlist.json', userList);
        const self = userList.find((user) => user.uid === bot.selfId || user.username === bot.config.usename);
        if (self && bot.user) {
            bot.user.name = self.username;
            bot.user.avatar = self.avatar;
        }
    }
    return { userList, roomList: {} };
};
export const bulkDataPacket = async (message, bot) => {
    if (message.startsWith('%')) {
        let rawData;
        let roomState;
        if (message.startsWith('%1')) {
            const stateDelimiterIndex = message.search(/""(?:https?:\/\/|(?:cartoon|anime|scenery|couple|female)\/)/);
            const delimiterIndex = stateDelimiterIndex !== -1 ? stateDelimiterIndex : message.indexOf('""');
            if (delimiterIndex !== -1) {
                roomState = parseRoomState(message.slice(0, delimiterIndex));
                rawData = message.slice(delimiterIndex + 2);
            }
            else {
                rawData = message.slice(2);
            }
        }
        else {
            rawData = message.startsWith('%*"') ? message.slice(3) : message.slice(1);
        }
        const parts = rawData.split('\\"');
        let userAndRoomDataRaw = parts[0];
        if (userAndRoomDataRaw.endsWith("'")) {
            userAndRoomDataRaw = userAndRoomDataRaw.slice(0, -1);
        }
        const userList = [];
        const roomList = {};
        const segments = userAndRoomDataRaw.split('<');
        const roomIdRegex = /^(?=.*[a-f])([a-f0-9]{10,}_?)+$/;
        for (const segment of segments) {
            if (!segment.trim())
                continue;
            const fields = segment.split('>');
            const candidateId = fields[0];
            if (roomIdRegex.test(candidateId)) {
                const idPath = candidateId.split('_');
                const roomName = fields[1] || '';
                const rawDescField = fields[5] || '';
                let description = '';
                let background = '';
                const imageMatch = rawDescField.match(/^(?:(?:https?|s):\/\/|:\/\/|\/\/)\S+/);
                if (imageMatch) {
                    const imageUrl = imageMatch[0];
                    background = normalizeRoomImageUrl(imageUrl);
                    description = rawDescField.slice(imageUrl.length).trim().split('&&')[0].trim();
                }
                else {
                    description = rawDescField.split('&&')[0].trim();
                }
                let currentLevel = roomList;
                for (let j = 0; j < idPath.length - 1; j++) {
                    const idPart = idPath[j];
                    if (!currentLevel[idPart]) {
                        currentLevel[idPart] = {};
                    }
                    currentLevel = currentLevel[idPart];
                }
                const finalId = idPath[idPath.length - 1];
                if (idPath.length > 1) {
                    const parent = currentLevel;
                    if (!parent.rooms) {
                        parent.rooms = [];
                    }
                    if (!parent.rooms.includes(finalId)) {
                        parent.rooms.push(finalId);
                    }
                }
                currentLevel[finalId] = {
                    ...currentLevel[finalId],
                    id: finalId,
                    name: roomName,
                    description: description,
                    background: background,
                    avatar: background || DEFAULT_AVATAR,
                    users: [],
                    online: 0,
                };
            }
            else if (fields[0].includes('/')) {
                userList.push({
                    avatar: parseAvatar(fields[0]),
                    username: decode(fields[2]),
                    color: fields[3],
                    room: fields[4],
                    uid: fields[8],
                });
            }
        }
        const loginObj = bot.wsClient?.loginObj;
        const loginUsername = loginObj?.n;
        let self = loginUsername ? userList.find((user) => user.username === loginUsername) : undefined;
        if (!self && loginUsername) {
            self = {
                avatar: bot.user?.avatar || '',
                username: loginUsername,
                color: bot.config.color || '',
                room: loginObj?.r || bot.config.roomId,
                uid: loginObj?.uid || bot.config.uid,
            };
            userList.push(self);
        }
        if (Object.keys(roomList).length > 0) {
            const roomMap = new Map();
            function collectRooms(level) {
                for (const key in level) {
                    const item = level[key];
                    if (!item || typeof item !== 'object')
                        continue;
                    if (item.id && item.name) {
                        roomMap.set(item.id, item);
                    }
                    collectRooms(item);
                }
            }
            collectRooms(roomList);
            for (const user of userList) {
                if (user.room && roomMap.has(user.room)) {
                    const room = roomMap.get(user.room);
                    room.users.push(user.uid);
                    room.online++;
                }
            }
        }
        const writeTasks = [];
        if (userList.length > 0) {
            writeTasks.push(writeWJ(bot, 'wsdata/userlist.json', userList));
        }
        if (Object.keys(roomList).length > 0) {
            writeTasks.push(writeWJ(bot, 'wsdata/roomlist.json', roomList));
        }
        if (roomState) {
            writeTasks.push(writeWJ(bot, 'wsdata/roomState.json', roomState));
        }
        if (writeTasks.length > 0) {
            await Promise.all(writeTasks);
        }
        bot.onUserListUpdated();
        if (self) {
            bot.user.name = self.username;
            bot.user.avatar = self.avatar;
            bot.selfId = self.uid;
            bot.userId = self.uid;
        }
        else {
            const fallback = await bot.getSelf();
            bot.user.name = fallback.name;
            bot.user.avatar = fallback.avatar;
        }
        return {
            userList,
            roomList,
            roomState,
        };
    }
    if (bot.awaitingUserListRefresh && isOnlineUserListPacket(message)) {
        const result = await parseOnlineUserList(message, bot);
        bot.onUserListUpdated();
        return result;
    }
};
