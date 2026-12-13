export default (uid, money, message = '') => {
    const data = JSON.stringify({
        g: uid,
        c: money,
        m: message,
    });
    return `+$${data}`;
};
export const parsePaymentCallback = (message) => {
    if (message.substring(0, 2) === '|$') {
        return {
            money: Number(message.substring(2)),
        };
    }
};
