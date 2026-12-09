import { once } from 'node:events'
import type { AddressInfo, Socket } from 'node:net'
import type { Server } from 'node:http'
import type { HostedPluginPage, PluginContextExtras } from '../../../types/plugin/ctx.ts'

export async function hostPage(
  page: HostedPluginPage,
  signal: AbortSignal,
  register: NonNullable<PluginContextExtras['registerPage']>,
) {
  const host = '127.0.0.1'
  const base = new URL('http://' + host)
  const entry = new URL(page.entry ?? '/', base)
  if (entry.origin !== base.origin || entry.username || entry.password)
    throw Error('页面入口需要使用当前服务内的路径')
  signal.throwIfAborted()
  const server: Server = page.createServer()
  if (server.listening) throw Error('页面服务已监听，请交由框架分配端口')
  const sockets = new Set<Socket>()
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  const close = () => {
    server.close()
    for (const socket of sockets) socket.destroy()
  }
  try {
    const ready = once(server, 'listening')
    server.listen(0, host)
    await ready
    signal.throwIfAborted()
    entry.port = String((server.address() as AddressInfo).port)
    const dispose = register({ ...page, url: entry.href, followConsoleNetwork: false }, close)
    return { url: entry.href, dispose }
  } catch (error) {
    close()
    throw error
  }
}
