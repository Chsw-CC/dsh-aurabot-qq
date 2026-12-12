import { createServer } from 'node:net'
import { isIP } from 'node:net'

export function launcherNetwork(env) {
  const host = env.DSH_HOST || '127.0.0.1'
  if (!isIP(host) || host === '0.0.0.0' || host === '::') throw Error('DSH_HOST 需要具体的网卡地址')
  const port = Number(env.DSH_PORT ?? (host === '::1' || host.startsWith('127.') ? 8787 : 7643))
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('DSH_PORT 无效')
  return {
    host,
    preferredPort: port,
    portStart: Math.max(1, port - 10),
    portEnd: Math.min(65535, port + 10),
  }
}

export async function availablePort(host, first, last) {
  if (first === 0) return 0
  for (let port = first; port <= last; port++) {
    const probe = createServer()
    try {
      await new Promise((resolve, reject) => {
        probe.once('error', reject)
        probe.listen({ host, port, exclusive: true }, resolve)
      })
      await new Promise((resolve) => probe.close(resolve))
      return port
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error('配置范围内的控制台端口均被占用')
}
