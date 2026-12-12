import { join } from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'

export const logScope = new AsyncLocalStorage<(message: string) => void>()

export function logInfo(..._messages: unknown[]) {}
export const loginfolive = logInfo
export function loggerError(message: unknown, _cause?: unknown) {
  logScope.getStore()?.(String(message).split(/[:：]/, 1)[0].slice(0, 100))
}
export function getDataFilePath(ctx, uid, ...parts) {
  return join(ctx.dataDir, String(uid), ...parts)
}
