import { acknowledged } from "../bot/send-events.js";
export function reallySent(receipt) {
    if (!acknowledged(receipt) || receipt == null)
        return false;
    if (Array.isArray(receipt))
        return receipt.some(reallySent);
    if (typeof receipt === 'object') {
        const result = receipt;
        return reallySent(result.id ?? result.message_id ?? result.ok === true);
    }
    if (typeof receipt === 'string')
        return Boolean(receipt) && !receipt.startsWith('sim-');
    return typeof receipt === 'number' || receipt === true;
}
