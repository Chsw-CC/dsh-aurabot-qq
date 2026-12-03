import { join } from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'

export const logScope = new AsyncLocalStorage()
// The reference adapter's debug messages include raw HTTP and WebSocket payloads.
export function logInfo() {}
export const loginfolive = logInfo
export function loggerError(message) { logScope.getStore()?.(String(message).split(/[:：]/, 1)[0].slice(0, 100)) }
export function getDataFilePath(ctx, uid, ...parts) {
  return join(ctx.dataDir, String(uid), ...parts)
}
