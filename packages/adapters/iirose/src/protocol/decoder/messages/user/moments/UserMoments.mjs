/**
 * 解析用户动态
 * @param message 消息
 * @returns {UserMoments | null}
 */
export const parseUserMoments = (message) => {
    if (!message.startsWith(':*')) {
        return null;
    }
    const parts = message.substring(2).split('"');
    if (parts.length < 2) {
        return null;
    }
    const background = parts[0];
    const momentsData = parts.slice(1).join('"');
    const momentStrings = momentsData.split('<');
    const moments = [];
    for (const momentString of momentStrings) {
        if (momentString.trim() === '')
            continue;
        const momentParts = momentString.split('>');
        if (momentParts.length >= 9) {
            const moment = {
                name: momentParts[0],
                avatar: momentParts[1],
                unknownFlag: momentParts[2],
                content: momentParts[3],
                image: momentParts[4] || undefined,
                timestamp1: momentParts[5],
                timestamp2: momentParts[6],
                color: momentParts[7],
                uid: momentParts[8],
            };
            moments.push(moment);
        }
    }
    return {
        background,
        moments,
    };
};
