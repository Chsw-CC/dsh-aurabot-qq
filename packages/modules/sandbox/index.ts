import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { AdapterHandle } from '../../../src/types/adapter/adapter.ts'
import { consoleNetwork } from '../../../src/core/config/listen.ts'
import { satoriAdapter } from '../../adapters/index.ts'
import { createSandboxServer, type SandboxServerOptions } from './server.ts'

export { Config, Config as config } from './config.ts'
export const name = '聊天沙盒'
export const version = '1.0.0'
export const description = '通过本地 Satori 连接测试指令、插件与 AI 对话'
export const reloadOnConfig = true

export function apply(ctx: PluginContext, settings: SandboxServerOptions & { autoConnect: boolean }) {
  const platform = settings.platform || 'sandbox'
  const server = createSandboxServer({ ...settings, ...consoleNetwork(ctx.root.config.consoleNetwork), log: message => ctx.logger.info(message) })
  let adapter: AdapterHandle | undefined
  let disposed = false
  let error = ''
  let removeStatus: (() => void) | undefined
  const syncStatus = () => {
    const commandsOff = ctx.root.config.modules?.commands?.enabled === false || ctx.root.config.ext?.commands?.registerCommands === false
    if (!commandsOff) { removeStatus?.(); removeStatus = undefined }
    else if (!removeStatus) removeStatus = ctx.platform(platform).command('status').description('查看沙盒连接状态').action(({ session }) => {
      if (session.bot.selfId !== (settings.selfId || 'sandbox-bot')) return
      return session.send('沙盒机器人在线 · ' + platform)
    })
  }
  syncStatus()
  ctx.on('config', syncStatus)
  async function start() {
    await server.start()
    if (disposed) return
    ctx.page({ path: '/sandbox', name, order: 40, url: server.url })
    if (!settings.autoConnect) return
    adapter = await ctx.adapter(satoriAdapter(), { endpoint: server.url, token: settings.token, platform })
    if (disposed) await adapter.dispose()
  }

  const ready = start().catch(cause => {
    if (disposed) return
    error = cause instanceof Error ? cause.message : String(cause)
    ctx.logger.warn('沙盒启动失败', error)
  })
  ctx.server.get('/sandbox/status', () => ({
    ok: !error, error, running: server.running, url: server.url, endpoint: server.url, platform,
    connected: adapter?.bot.status === 'online', botId: adapter?.bot.id,
  }))
  return {
    server, ready,
    async dispose() {
      disposed = true
      try { await adapter?.dispose() } finally { await server.close() }
    },
  }
}
