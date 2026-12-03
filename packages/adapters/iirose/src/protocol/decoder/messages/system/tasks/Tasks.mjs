import { parseAvatar } from "../../../../utils/utils.mjs";
/**
 * 解析任务数据
 * @param message 消息
 * @returns {Tasks | null}
 */
export const parseTasks = (message) => {
    if (!message.startsWith(':+')) {
        return null;
    }
    const content = message.substring(2);
    if (!content)
        return { tasks: [] };
    const tasks = content.split('<').map(taskString => {
        const parts = taskString.split('>');
        return {
            name: parts[0],
            avatar: parseAvatar(parts[1]),
            type: parts[2],
            content: parts[3],
            // ... and so on
        };
    });
    return { tasks };
};
