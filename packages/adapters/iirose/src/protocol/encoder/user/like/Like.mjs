/**
 * 点赞用户
 * @param uid 用户UID
 * @param message 附带消息 (可选)
 * @returns {string}
 */
export default (uid, message = '') => {
    // 点赞功能
    let data = `+*${uid}`;
    if (message) {
        data += ` ${message}`;
    }
    return data;
};
