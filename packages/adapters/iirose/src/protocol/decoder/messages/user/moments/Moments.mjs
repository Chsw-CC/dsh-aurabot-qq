import { parseAvatar } from "../../../../utils/utils.mjs";
/**
 * 解析朋友圈数据
 * @param message 消息
 * @returns {Moments | null}
 */
export const parseMoments = (message) => {
    if (!message.startsWith(':=')) {
        return null;
    }
    const content = message.substring(2);
    if (!content)
        return { posts: [] };
    const posts = content.split('<').map(postString => {
        const parts = postString.split('>');
        return {
            name: parts[0],
            avatar: parseAvatar(parts[1]),
            type: parts[2],
            uid: parts[3],
            content: parts[4],
            // ... and so on
        };
    });
    return { posts };
};
