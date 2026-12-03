import { decode } from "../../../../utils/entities.mjs";
import { parseAvatar } from "../../../../utils/utils.mjs";
const toNumber = (value) => {
    if (!value)
        return 0;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};
const toLocalTime = (value) => {
    const timestamp = Number(value);
    if (!value || !Number.isFinite(timestamp))
        return '';
    return new Date(timestamp * 1000).toLocaleString();
};
/** 解码 IIROSE 资料里的 HTML 实体，包括数字实体 */
const decodeProfile = (value) => decode(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
const splitList = (value) => decodeProfile(value || '')
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
const normalizeImage = (value) => {
    const trimmed = value.trim();
    if (!trimmed)
        return '';
    if (trimmed.startsWith('http'))
        return trimmed;
    // 旧数据缺失协议头时统一补成 https
    if (trimmed.startsWith('://'))
        return trimmed.replace(/^:\/\//, 'https://');
    if (trimmed.startsWith('cartoon/'))
        return parseAvatar(trimmed);
    return trimmed;
};
const parseProfileImages = (value) => {
    const images = decodeProfile(value || '')
        .split(/\s+/)
        .map(normalizeImage)
        .filter(Boolean);
    return {
        album: images[0] || '',
        background: images[1] || images[0] || '',
    };
};
const parseBackgroundMusic = (value) => {
    const musicParts = decodeProfile(value || '').split('@|');
    const media = (musicParts[0] || '')
        .trim()
        .split(/\s+/)
        .map(normalizeImage)
        .filter(Boolean);
    const link = musicParts[4] || '';
    return {
        name: musicParts[1] || '',
        artist: musicParts[2] || '',
        audio: media[0] || '',
        cover: media[1] || '',
        link: link.startsWith('s://') ? link.replace(/^s:\/\//, 'https://') : link,
    };
};
const parseLikers = (value) => {
    const likeParts = decodeProfile(value || '').split('"');
    const likesMatch = likeParts[0]?.match(/\d+/);
    const likers = (likeParts[1] || '')
        .split("'")
        .map((item) => decodeProfile(item).trim())
        .filter(Boolean);
    return {
        likes: likesMatch ? Number(likesMatch[0]) : 0,
        likers,
    };
};
const parseCommunities = (value) => decodeProfile(value || '')
    .split('"')
    .map((item) => item.replace(/^@/, '').trim())
    .filter(Boolean);
const parseAlbumImages = (value) => decodeProfile(value || '')
    .split('<')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
    const match = entry.match(/^(\S+)(?:\s+(\d{10,}))?(?:\s+([\s\S]*))?$/);
    if (!match) {
        return { url: normalizeImage(entry), description: '' };
    }
    return {
        url: normalizeImage(match[1] || ''),
        timestamp: match[2] ? Number(match[2]) : undefined,
        description: (match[3] || '').trim(),
    };
})
    .filter((image) => Boolean(image.url));
/**
 * 解析通过用户名获取的完整用户资料
 * @param data 服务器返回的 +1 资料报文
 * @param bot IIROSE_Bot 实例
 * @param fallbackUsername 查询时使用的用户名
 */
export function parseFullUserProfileByName(data, bot, fallbackUsername) {
    try {
        const p = data.slice(1).split('>');
        if (p[0] !== '1') {
            return null;
        }
        const displayName = decodeProfile(`${p[1] || ''}${p[2] || ''}`).trim();
        const birthdayTimestamp = Number(p[3]);
        const birthday = p[3] && Number.isFinite(birthdayTimestamp) ? new Date(birthdayTimestamp * 1000) : null;
        const profileImages = parseProfileImages(p[9]);
        const hobbies = splitList(p[6]);
        const friends = splitList(p[7]);
        const { likes, likers } = parseLikers(p[16]);
        const follow = (p[18] || '0<0').split('<');
        const impressionParts = decodeProfile(p[41] || '').replace(/^[@*]/, '').split(',');
        const dislikesMatch = (p[29] || '').match(/\d+/);
        const totalActivity = toNumber(p[40]);
        return {
            username: fallbackUsername || displayName,
            surname: decodeProfile(p[1] || ''),
            givenName: decodeProfile(p[2] || ''),
            nickname: fallbackUsername || displayName,
            hobby: hobbies.join(','),
            sandbox: '',
            isCertified: false,
            activity: totalActivity,
            location: '',
            locationId: '',
            comments: likers,
            id: '',
            gender: 'unknown',
            birthday: birthday ? birthday.toLocaleDateString() : '',
            age: birthday ? Math.floor((Date.now() - birthday.getTime()) / (1000 * 60 * 60 * 24 * 365.25)) : 0,
            residence: decodeProfile(p[4] || p[5] || '').trim(),
            hobbies,
            friends,
            bio: decodeProfile(p[8] || '').trim(),
            album: profileImages.album,
            background: profileImages.background,
            backgroundMusic: parseBackgroundMusic(p[11]),
            lastLoginTime: toLocalTime(p[12]),
            visits: toNumber(p[13]),
            title: decodeProfile(p[14] || '').trim(),
            accountStatus: p[27] || '',
            status: p[28] || '',
            timezone: p[15] || '',
            likes,
            likers,
            topLiker: likers[0] || '',
            money: toNumber(p[17]),
            following: toNumber(follow[0]),
            followers: toNumber(follow[1]),
            contribution: toNumber(p[19]),
            communities: parseCommunities(p[21]),
            tag: decodeProfile(p[22] || '').trim(),
            registrationTime: toLocalTime(p[24]),
            onlineDuration: toNumber(p[25]),
            todayActivity: toNumber(p[42]),
            totalActivity,
            credit: toNumber(p[32]),
            bankDeposit: toNumber(p[33]),
            debt: toNumber(p[34]),
            donations: toNumber(p[35]),
            dislikes: dislikesMatch ? Number(dislikesMatch[0]) : 0,
            impression: {
                count: toNumber(impressionParts[0]),
                percentage: toNumber(impressionParts[1]),
                multiplier: toNumber(impressionParts[2]),
            },
            albumImages: parseAlbumImages(p[31]),
        };
    }
    catch (error) {
        bot.logger.error('Failed to parse full user profile by name:', error);
        return null;
    }
}
