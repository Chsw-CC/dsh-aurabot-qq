export default (roomId, password) => {
    return `m${roomId}${password ? '>' + password : ''}`;
};
