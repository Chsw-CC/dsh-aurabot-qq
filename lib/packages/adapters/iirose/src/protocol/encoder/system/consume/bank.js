export const bankGet = () => {
    return '>*';
};
export const bankDeposit = (amount) => {
    return `>^a${amount}`;
};
export const bankWithdraw = (amount) => {
    return `>^b${amount}`;
};
