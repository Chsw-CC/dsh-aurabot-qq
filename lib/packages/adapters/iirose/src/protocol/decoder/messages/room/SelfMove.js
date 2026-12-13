export const selfMove = (message) => {
    if (message.substring(0, 2) === '-*') {
        const msg = {
            id: message.substring(2),
        };
        return msg;
    }
};
