import { parseAvatar } from "../../../../utils/utils.mjs";
/**
 * 解析论坛数据
 * @param message 消息
 * @returns {Forum | null}
 */
export const parseForum = (message) => {
    if (!message.startsWith(':-')) {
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
            content: parts[3],
            // ... and so on
        };
    });
    return { posts };
};
