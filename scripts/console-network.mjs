import { createServer } from 'node:net'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, networkInterfaces } from 'node:os'
import { consoleNetwork } from '../src/core/config/listen.ts'

export async function readConsoleNetwork(env) {
  const data = env.AURABOT_DATA_DIR || join(env.DSH_HOME || join(homedir(), '.dsh'), 'plugins-data', 'aurabot')
  let settings
  try { settings = JSON.parse(await readFile(join(data, 'config.json'), 'utf8')).consoleNetwork }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  const port = Number(env.DSH_PORT ?? 8787)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('DSH_PORT 无效')
  const network = consoleNetwork(settings, port || 8787)
  const interfaces = Object.values(networkInterfaces()).flatMap(list => list || [])
  if (!interfaces.some(ip => ip.address === network.host)) network.host = '127.0.0.1'
  return { ...network, preferredPort: port }

}

export async function availablePort(host, first, last) {
  if (first === 0) return 0
  for (let port = first; port <= last; port++) {
    const probes = []
    try {
      for (const address of new Set([host, '127.0.0.1'])) {
        const probe = createServer()
        await new Promise((resolve, reject) => {
          probe.once('error', reject)
          probe.listen({host:address, port, exclusive:true}, resolve)
        })
        probes.push(probe)
      }
      return port
    } catch (error) { if (error.code !== 'EADDRINUSE') throw error }
    finally { await Promise.all(probes.map(probe => new Promise(resolve => probe.close(resolve)))) }
  }
  throw new Error('配置范围内的控制台端口均被占用')
}
