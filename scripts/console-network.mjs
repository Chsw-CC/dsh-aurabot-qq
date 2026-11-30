import { createServer } from 'node:net'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { consoleNetwork } from '../src/core/config/listen.ts'

export async function readConsoleNetwork(env) {
  const data = env.AURABOT_DATA_DIR || join(env.DSH_HOME || join(homedir(), '.dsh'), 'plugins-data', 'aurabot')
  let settings
  try { settings = JSON.parse(await readFile(join(data, 'config.json'), 'utf8')).consoleNetwork }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  // Older panels offered a wildcard which DSH cannot bind. Keep the console
  // reachable locally until its operator chooses a specific interface.
  if (settings?.host === '0.0.0.0') settings = { ...settings, host: '127.0.0.1' }
  const port = Number(env.DSH_PORT ?? 8787)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('DSH_PORT 无效')
  return { ...consoleNetwork(settings, port || 8787), preferredPort: port }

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
      await new Promise(resolve => probe.close(resolve))
      return port
    } catch (error) { if (error.code !== 'EADDRINUSE') throw error }
  }
  throw new Error('配置范围内的控制台端口均被占用')
}
