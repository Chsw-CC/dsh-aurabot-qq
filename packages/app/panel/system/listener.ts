import { createServer } from 'node:net'

// Update only the running HTTP carrier. The AuraBot launcher reads the same
// address from config.json on the next start; no DSH profile override is needed.
export function consoleListener(ctx, log) {
  const entry = () => Array.from<any>(ctx.get('loader')?.entries() || [])
    .find(row => row.options?.name === '@deepseek-ai/dsh-host-webserver' && row.fiber?.state === 2)
  let pending = false
  return {
    status: () => ({ host:ctx.webServer.host, port:ctx.webServer.port, managed:Boolean(entry()) }),
    async prepare(host: string) {
      if (host === ctx.webServer.host) return
      const row = entry()
      if (!row) throw Error('当前宿主管理自己的监听地址，请在宿主的网络设置中修改。')
      if (pending) throw Error('正在切换监听地址，请稍后重试')
      const probe = createServer()
      await new Promise<void>((resolve,reject) => {
        probe.once('error',reject)
        probe.listen({host,port:ctx.webServer.port,exclusive:true},()=>probe.close(()=>resolve()))
      })
      const previous = row.options.config
      return async () => {
        if (pending) return
        pending = true
        try { await row.update({config:{...previous,host}}) }
        catch (error) {
          log.error('切换控制台监听地址失败：',error.message)
          await row.update({config:previous})
        } finally { pending = false }
      }
    },
  }
}
