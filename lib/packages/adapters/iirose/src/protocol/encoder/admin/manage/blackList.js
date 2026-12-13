export default (username, time, intro) => {
    return `!h4["4","${username}","${time}","${intro || 'undefined'}"]`;
};
export const blackListQuery = () => {
    return '!h4["3"]';
};
export const blackListRemove = (uid) => {
    return `!h4["1","0_${uid}"]`;
};
export const blackListClear = () => {
    return '!h4["2"]';
};
