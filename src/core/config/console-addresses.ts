import { networkInterfaces } from 'node:os'

export function consoleAddresses() {
  const options = [{ value: '127.0.0.1', label: '仅本机 · 127.0.0.1' }]
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const ip of addresses || []) {
      if (ip.family !== 'IPv4' || ip.internal || ip.address.startsWith('169.254.')) continue
      options.push({ value: ip.address, label: name + ' · ' + ip.address })
    }
  }
  return options
}
