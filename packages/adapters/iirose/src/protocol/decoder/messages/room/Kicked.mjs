/**
 * 机器人自己被踢出房间
 * 收到: -k
 */
export const kicked = (message) => {
    return message === '-k' ? true : undefined;
};
