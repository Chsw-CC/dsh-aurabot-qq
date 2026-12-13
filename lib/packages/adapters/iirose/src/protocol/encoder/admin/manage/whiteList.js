export default (username, time, intro) => {
    return `!hw["4","${username}","${time}","${intro || 'undefined'}"]`;
};
