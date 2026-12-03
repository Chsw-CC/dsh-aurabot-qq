/**
 * 获取银行信息
 * @returns {string}
 */
export const bankGet = () => {
    return '>*';
};
/**
 * 存款
 * @param amount 金额
 * @returns {string}
 */
export const bankDeposit = (amount) => {
    return `>^a${amount}`;
};
/**
 * 取款
 * @param amount 金额
 * @returns {string}
 */
export const bankWithdraw = (amount) => {
    return `>^b${amount}`;
};
