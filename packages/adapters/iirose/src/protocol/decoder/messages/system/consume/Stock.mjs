export const isStockResponse = (message) => message.startsWith('>') && !message.startsWith('>$');
/**
 * 解析股票信息
 * @param message 消息
 * @param bot bot实例
 * @returns {Stock | null}
 */
export const stock = (message, bot) => {
    if (!isStockResponse(message))
        return;
    const list = message.substring(1).split('>')[0].split('"');
    if (list.length === 5) {
        const data = {
            unitPrice: Number(Number(list[2]).toFixed(4)),
            totalStock: Number(list[0]),
            personalStock: Number(list[3]),
            totalMoney: Number(Number(list[1]).toFixed(4)),
            personalMoney: Number(list[4]),
        };
        bot.handleStockUpdate(data);
        return (data);
    }
    bot.loggerWarn('[stock] 股价回包字段数异常，已忽略:', JSON.stringify(message.slice(0, 120)));
    return null;
};
