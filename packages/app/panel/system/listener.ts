import { createServer } from 'node:net'
import { loopbackEntry } from './loopback-entry.ts'
import { registerBrowserLogin } from './browser-login.ts'

// Update only the running HTTP carrier. The AuraBot launcher reads the same
// address from config.json on the next start; no DSH profile override is needed.
export function consoleListener(ctx, log) {
  const entry = () => Array.from<any>(ctx.get('loader')?.entries() || [])
    .find(row => row.options?.name === '@deepseek-ai/dsh-host-webserver' && row.fiber?.state === 2)
  registerBrowserLogin(ctx)
  let pending = false
  let disposed = false
  let alias: ReturnType<typeof loopbackEntry> | undefined
  const closeAlias = () => {
    if (!alias) return
    alias.close(); alias.closeAllConnections(); alias = undefined
  }
  const openAlias = () => {
    const {host, port, protocol} = ctx.webServer
    if (disposed || alias || !host || !port || host === '127.0.0.1' || host === '0.0.0.0') return
    alias = loopbackEntry(host,port,protocol || 'http:',() => {
      if (pending || disposed) return
      const row = entry()
      if (row) void rebind(row,'127.0.0.1').catch(error => log.error('恢复本机入口失败：',error.message))
    })
    alias.on('error', error => log.error('本机控制台入口监听失败：',error.message))
  }
  ctx.effect(() => { openAlias(); return () => { disposed = true; closeAlias() } },'aurabot: 本机控制台入口')
  async function rebind(row, host: string) {
    if (pending || disposed) return
    pending = true
    const previous = row.options.config
    closeAlias()
    try { await row.update({config:{...previous,host}}) }
    catch (error) {
      log.error('切换控制台监听地址失败：',error.message)
      await row.update({config:previous})
    } finally { pending = false; if (!disposed) openAlias() }
  }
  return {
    status: () => ({ host:ctx.webServer.host, port:ctx.webServer.port, managed:Boolean(entry()) }),
    async prepare(host: string) {
      if (host === ctx.webServer.host) return
      const row = entry()
      if (!row) throw Error('当前宿主管理自己的监听地址，请在宿主的网络设置中修改。')
      if (pending) throw Error('正在切换监听地址，请稍后重试')
      const usingAlias = host === '127.0.0.1' && alias?.listening
      const probe = createServer()
      if (!usingAlias) await new Promise<void>((resolve,reject) => {
        probe.once('error',reject)
        probe.listen({host,port:ctx.webServer.port,exclusive:true},()=>probe.close(()=>resolve()))
      })
      return () => rebind(row,host)
    },
  }
}
