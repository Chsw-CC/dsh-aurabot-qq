export default (type, username, time, intro) => {
    const typeMap = {
        chat: '41',
        music: '42',
        all: '43',
    };
    return `!h3["${typeMap[type]}","${username}","${time}","${intro}"]`;
};
export const muteList = () => {
    return '!h3["3"]';
};
export const unmute = (uid) => {
    return `!h3["1","0_${uid}"]`;
};
export const clearMuteList = () => {
    return '!h3["2"]';
};
