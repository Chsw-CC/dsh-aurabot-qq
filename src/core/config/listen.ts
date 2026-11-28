import { isIP } from 'node:net'

export const consoleNetworkDefaults = { host: '127.0.0.1', portStart: 8787, portEnd: 8796 }

export function validPortRange(start: unknown, end: unknown) {
  return Number.isInteger(start) && Number.isInteger(end) && Number(start) >= 1 &&
    Number(end) <= 65535 && Number(end) - Number(start) >= 9
}

export function consoleNetwork(value: Partial<typeof consoleNetworkDefaults> = {}) {
  const { host, portStart, portEnd } = { ...consoleNetworkDefaults, ...value }
  const address = host === 'localhost' ? '127.0.0.1' : host
  if (!isIP(address) || address === '0.0.0.0' || address === '::') throw new Error('监听地址请填写 localhost 或本机网卡的具体 IP 地址')
  if (!validPortRange(portStart, portEnd)) throw new Error('端口范围须在 1 至 65535 之间，且至少包含 10 个端口')
  return { host: address, portStart, portEnd }
}
