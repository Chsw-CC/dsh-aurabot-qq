import { join } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
export const logScope = new AsyncLocalStorage();
export function logInfo(..._messages) { }
export const loginfolive = logInfo;
export function loggerError(message, _cause) {
    logScope.getStore()?.(String(message).split(/[:：]/, 1)[0].slice(0, 100));
}
export function getDataFilePath(ctx, uid, ...parts) {
    return join(ctx.dataDir, String(uid), ...parts);
}
