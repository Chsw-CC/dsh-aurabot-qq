import { randomInt } from 'node:crypto'
export const DEFAULT_DURATION_MS = 30 * 60 * 1000;
export const formatDuration = (duration, defaultMs = DEFAULT_DURATION_MS) => {
    if (typeof duration === 'number') {
        return formatDurationMs(duration);
    }
    const trimmed = duration.trim();
    if (!trimmed) {
        return formatDurationMs(defaultMs);
    }
    if (/^\d+(?:\.\d+)?[dhms]$/i.test(trimmed) || trimmed === '&') {
        return trimmed.toLowerCase();
    }
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? formatDurationMs(numeric) : trimmed;
};
export const DEFAULT_AVATAR = 'https://iirose.com/favicon.ico';
export const normalizeRoomImageUrl = (value) => {
    if (!value)
        return '';
    const trimmed = value.trim();
    if (trimmed.startsWith('http://'))
        return `https://${trimmed.slice(7)}`;
    if (trimmed.startsWith('https://'))
        return trimmed;
    if (trimmed.startsWith('//'))
        return `https:${trimmed}`;
    if (trimmed.startsWith('s://'))
        return `https://${trimmed.slice(4)}`;
    if (trimmed.startsWith('://'))
        return `https://${trimmed.slice(3)}`;
    return trimmed;
};
export const parseAvatar = (avatar) => {
    if (!avatar)
        return '';
    if (avatar.startsWith('http')) {
        return avatar;
    }
    // iirose 头像资源已强制 https
    return `https://s.iirose.com/images/icon/${avatar}.jpg`;
};
export const findUserNameById = async (bot, userId) => {
    const userlist = await readJsonData(bot, 'wsdata/userlist.json');
    if (!userlist)
        return undefined;
    const user = userlist.find(u => u.uid === userId);
    return user ? user.username : undefined;
};
export const findUserIdByName = async (bot, username) => {
    const userlist = await readJsonData(bot, 'wsdata/userlist.json');
    if (!userlist)
        return undefined;
    const user = userlist.find(u => u.username === username);
    return user ? user.uid : undefined;
};

export async function writeWJ(bot, key, value) { await bot.save(key, value) }
export async function readJsonData(bot, key) { return bot.load(key) }

function formatDurationMs(durationMs) {
    const seconds = Math.round(durationMs / 1000);
    if (seconds % 86400 === 0) {
        return `${seconds / 86400}d`;
    }
    if (seconds % 3600 === 0) {
        return `${seconds / 3600}h`;
    }
    if (seconds % 60 === 0) {
        return `${seconds / 60}m`;
    }
    return `${seconds}s`;
}

export function generateMessageId() { return String(randomInt(1e11, 1e12)) }

