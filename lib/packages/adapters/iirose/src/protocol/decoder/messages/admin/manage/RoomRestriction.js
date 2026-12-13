export const SPEECH_RESTRICTION_PREFIX = '_~!';
export const MUSIC_RESTRICTION_PREFIX = '_~@';
export const BOTH_RESTRICTION_PREFIX = '_~#';
export const MUTE_LIST_PREFIX = 'a2';
export const MUTE_ADD_ACK_PREFIXES = ['_~F', '_~*', 'q3', '_~m1'];
export const MUTE_REMOVE_ACK_PREFIXES = ['q#', '_~F', '_~*', '_~m1'];
export const MUTE_CLEAR_ACK_PREFIXES = ['q#', '_~F', '_~*', '_~E', '_~m1'];
export const BLACKLIST_LIST_PREFIX = 'a2';
export const BLACKLIST_ADD_ACK_PREFIXES = ['_~F', '_~*', 'q4', '_~m1'];
export const BLACKLIST_REMOVE_ACK_PREFIXES = ['_~F', '_~*', 'q4', '_~m1'];
export const BLACKLIST_CLEAR_ACK_PREFIXES = ['_~F', '_~*', 'q4', '_~m1'];
export const parseRoomRestriction = (message) => {
    const speech = message.match(/^_~!([0-5])$/);
    if (speech) {
        return { type: 'speech', level: Number(speech[1]) };
    }
    const music = message.match(/^_~@([0-5])$/);
    if (music) {
        return { type: 'music', level: Number(music[1]) };
    }
    const both = message.match(/^_~#([0-5])\1$/);
    if (both) {
        return { type: 'both', level: Number(both[1]) };
    }
};
export const isRoomRestrictionAck = (message, type, level) => {
    const parsed = parseRoomRestriction(message);
    return parsed?.type === type && parsed.level === level;
};
export const parseMuteList = (message) => {
    if (!message.startsWith(MUTE_LIST_PREFIX))
        return undefined;
    const content = message.slice(2);
    if (!content)
        return [];
    return content.split('<').map((entry) => {
        const tmp = entry.split('>');
        return {
            username: tmp[0] || '',
            uid: (tmp[1] || '').replace(/^\$/, ''),
            expireAt: Number(tmp[2]) || 0,
            intro: tmp[3] || '',
            type: Number(tmp[4]) || 0,
        };
    });
};
export const parseMuteEvent = (message) => {
    if (message.startsWith('_~$')) {
        const tmp = message.slice(3).split('>');
        return {
            type: 'added',
            username: tmp[0] || undefined,
            expireAt: Number(tmp[1]) || undefined,
            intro: tmp[2] || undefined,
            muteType: Number(tmp[3]) || undefined,
        };
    }
    if (message.startsWith('_~^')) {
        const tmp = message.slice(3).split('>');
        return {
            type: 'removed',
            username: tmp[0] || undefined,
            muteType: Number(tmp[1]) || undefined,
        };
    }
    if (message.startsWith('q3')) {
        const tmp = message.slice(2).split('>');
        return {
            type: 'added',
            expireAt: Number(tmp[0]) || undefined,
            intro: tmp[1] || undefined,
            roomId: tmp[2] || undefined,
            muteType: Number(tmp[3]) || undefined,
        };
    }
    if (message.startsWith('q#')) {
        const tmp = message.slice(2).split('>');
        return {
            type: 'removed',
            roomId: tmp[0] || undefined,
            muteType: Number(tmp[1]) || undefined,
        };
    }
};
export const parseBlacklistList = (message) => {
    if (!message.startsWith(BLACKLIST_LIST_PREFIX))
        return undefined;
    const content = message.slice(2);
    if (!content)
        return [];
    return content.split('<').map((entry) => {
        const tmp = entry.split('>');
        return {
            username: tmp[0] || '',
            uid: (tmp[1] || '').replace(/^\$/, ''),
            expireAt: Number(tmp[2]) || 0,
            intro: tmp[3] || '',
        };
    });
};
export const parseBlacklistEvent = (message) => {
    if (message.startsWith('q4')) {
        const tmp = message.slice(2).split('>');
        return {
            type: 'added',
            expireAt: Number(tmp[0]) || undefined,
            intro: tmp[1] || undefined,
            roomId: tmp[2] || undefined,
        };
    }
    if (message.startsWith('m!b')) {
        const tmp = message.slice(3).split('#');
        return {
            type: 'blocked',
            expireAt: Number(tmp[0]) || undefined,
            intro: tmp[1] || undefined,
        };
    }
};
