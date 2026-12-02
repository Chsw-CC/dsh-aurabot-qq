import LocalWebSocket from 'ws'
import { registeredThemes } from '../../../src/core/config/plugin-themes.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { AdapterHandle } from '../../../src/types/adapter/adapter.ts'
import { Session } from '../../../src/core/pipeline/session.ts'
import { acceptsInbound } from '../../../src/chat/inbound/filter/global-access.ts'
import { consoleNetwork } from '../../../src/core/config/listen.ts'
import { satoriAdapter } from '../../adapters/index.ts'
import { createSandboxServer, type SandboxServerOptions } from './server.ts'

export { Config, Config as config } from './config.ts'
import { icon } from './client.ts'

export const inject = ['database']
export const name = '聊天沙盒'
export const version = '1.0.0'
export const description = '通过本地 Satori 连接测试指令、插件与 AI 对话'
export const reloadOnConfig = true

export function apply(ctx: PluginContext, settings: SandboxServerOptions & { autoConnect: boolean }) {
  const platform = 'sandbox'
  const server = createSandboxServer({ ...settings, themes: () => registeredThemes(ctx.services), database: ctx.dataDir('chat.sqlite'), storage: ctx.database, storeScope: ctx.instanceId, platform, defaultUserId: 'admin', defaultUserName: 'Admin',
    commands(actor) {
      const bot = adapter?.bot
      if (!bot || !acceptsInbound(ctx.root.config.inboundAccess, bot, actor)) return []
      const authority = ctx.services.get('session-authority')?.read({ platform, botId: bot.id }, actor)
      if (!authority) return []
      const session = new Session({ ...actor, bot, content: '', authority })
      return ctx.commands(session).flatMap(({ name, aliases, description }) =>
        [...new Set([name, ...(aliases || [])])].map(name => ({ name, description })))
    },
    ...consoleNetwork(), host: '127.0.0.1', log: message => ctx.logger.info(message), warn: message => ctx.logger.warn(message) })
  let adapter: AdapterHandle | undefined
  let disposed = false
  let error = ''
  async function start() {
    await server.start()
    if (disposed) return
    ctx.page({ path: '/sandbox', name, icon, order: 40, url: server.url })
    if (!settings.autoConnect) return
    adapter = await ctx.adapter(satoriAdapter(server.prepareMedia, LocalWebSocket as unknown as typeof WebSocket), { endpoint: server.url, token: settings.token, platform })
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
      await Promise.all([server.close(), adapter?.dispose()])
    },
  }
}
