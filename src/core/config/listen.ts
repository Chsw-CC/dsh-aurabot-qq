import { resolveConsoleHost } from './console-addresses.ts'
import { isIP } from 'node:net'

export const consoleNetworkDefaults = { host: '127.0.0.1', portStart: 8777, portEnd: 8797 }

export function validPortRange(start: unknown, end: unknown) {
  return Number.isInteger(start) && Number.isInteger(end) && Number(start) >= 1 &&
    Number(end) <= 65535 && Number(end) - Number(start) >= 9
}

export function runtimePort() {
  const index = process.argv.lastIndexOf('--port')
  const n = Number(process.env.AURABOT_CONSOLE_PORT || (index >= 0 ? process.argv[index + 1] : '') || process.env.DSH_PORT)
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : 8787
}

export function consoleNetwork(value: Partial<typeof consoleNetworkDefaults> = {}, port = runtimePort()) {
  const host = value.host || consoleNetworkDefaults.host
  const address = host === 'localhost' ? '127.0.0.1' : resolveConsoleHost(host)
  if (!isIP(address) || address === '::') throw new Error('无效的监听地址')
  return { host: address, portStart: Math.max(1, port - 10), portEnd: Math.min(65535, port + 10) }
}
