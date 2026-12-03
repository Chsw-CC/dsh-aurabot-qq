import { setTimeout as sleep } from 'node:timers/promises';
import { waitForResponse } from '../../utils/ws/response.mjs';
import { IIROSE_WSsend } from '../../utils/ws/index.mjs';
import { stockGet, stockBuy, stockSell } from '../../encoder/system/consume/stock.mjs';
import { bankGet, bankDeposit, bankWithdraw } from '../../encoder/system/consume/bank.mjs';
import getBalanceFunction from '../../encoder/user/getBalance.mjs';
import payment, { parsePaymentCallback } from '../../encoder/user/payment.mjs';
import { parseBalance } from '../../decoder/messages/user/consume/Balance.mjs';
import { isStockResponse, stock as parseStock } from '../../decoder/messages/system/consume/Stock.mjs';
import { bankCallback as parseBankCallback } from '../../decoder/messages/system/consume/BankCallback.mjs';
export const economyMethods = {
    stockBuy(numberData) {
        IIROSE_WSsend(this.bot, stockBuy(numberData));
    },
    stockSell(numberData) {
        IIROSE_WSsend(this.bot, stockSell(numberData));
    },
    async stockGet() {
        // 仅在连接暂不可用时重试一次。
        for (let attempt = 0; attempt < 2; attempt++) {
            const { data, reason } = await waitForResponse(this.bot, stockGet(), ['>'], {
                stopPropagation: false,
                matches: isStockResponse,
            });
            if (data)
                return parseStock(data, this.bot) ?? null;
            if (attempt === 0 && (reason === 'no-socket' || reason === 'connecting' || reason === 'closed')) {
                await sleep(500);
                continue;
            }
            this.bot.loggerWarn(`[stockGet] 未取得股价回包（${reason}）`);
            return null;
        }
        return null;
    },
    async bankGet() {
        const response = await this.bot.sendAndWaitForResponse(bankGet(), '>$', true);
        if (response) {
            return parseBankCallback(response, this.bot) || null;
        }
        return null;
    },
    bankDeposit(amount) {
        IIROSE_WSsend(this.bot, bankDeposit(amount));
    },
    bankWithdraw(amount) {
        IIROSE_WSsend(this.bot, bankWithdraw(amount));
    },
    async payment(uid, money, message) {
        const data = (message) ? payment(uid, money, message) : payment(uid, money);
        const response = await this.bot.sendAndWaitForResponse(data, '|$', true);
        if (response) {
            return parsePaymentCallback(response);
        }
        return null;
    },
    async getBalance() {
        const response = await this.bot.sendAndWaitForResponse(getBalanceFunction(), '`$', true);
        if (response) {
            return parseBalance(response);
        }
        return null;
    },
};
