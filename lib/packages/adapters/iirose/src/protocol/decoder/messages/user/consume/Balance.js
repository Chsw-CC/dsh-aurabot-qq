export const parseBalance = (message) => {
    if (message.startsWith('`$')) {
        const balance = parseFloat(message.substring(2));
        if (!isNaN(balance)) {
            return balance;
        }
    }
    return null;
};
