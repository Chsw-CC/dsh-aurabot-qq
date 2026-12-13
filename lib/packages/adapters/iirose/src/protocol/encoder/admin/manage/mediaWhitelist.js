export const mediaWhitelistQuery = () => {
    return '!hw["3"]';
};
export const mediaWhitelistAdd = (username, duration, intro) => {
    return `!hw["4","${username}","${duration}","${intro}"]`;
};
export const mediaWhitelistRemove = (uid) => {
    return `!hw["1","0_${uid}"]`;
};
export const mediaWhitelistClear = () => {
    return '!hw["2"]';
};
