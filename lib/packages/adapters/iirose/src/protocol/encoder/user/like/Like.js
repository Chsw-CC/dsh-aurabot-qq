export default (uid, message = '') => {
    let data = `+*${uid}`;
    if (message) {
        data += ` ${message}`;
    }
    return data;
};
