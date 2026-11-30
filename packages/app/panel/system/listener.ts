import { isIP } from 'node:net'
import { loopbackEntry } from './loopback-entry.ts'
import { registerBrowserLogin } from './browser-login.ts'

// The host owns its HTTP carrier. Only the optional local AuraBot entry belongs to this plugin.
export function consoleListener(ctx, log) {
  registerBrowserLogin(ctx)
  ctx.effect(() => {
    const {host, port, protocol} = ctx.webServer
    if (!isIP(host) || !port || host === '127.0.0.1' || host === '0.0.0.0' || host === '::') return
    const entry = loopbackEntry(host, port, protocol || 'http:')
    entry.on('error',error=>log.warn('AuraBot 本机入口未启动：',error.message))
    return () => { entry.close(); entry.closeAllConnections() }
  },'aurabot: 本机控制台入口')
  return { status: () => ({ host:ctx.webServer.host, port:ctx.webServer.port }) }
}
