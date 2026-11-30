import { networkInterfaces } from 'node:os'

export function consoleAddresses() {
  const options = [{ value: '127.0.0.1', label: '仅本机 · 127.0.0.1' }]
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const ip of addresses || []) {
      if (ip.family !== 'IPv4' || ip.internal || ip.address.startsWith('169.254.')) continue
      options.push({ value: ip.address, label: name + ' · ' + ip.address })
    }
  }
  if (options.length > 1) options.push({value:'0.0.0.0',label:'本机 + 局域网（自动选择一张网卡）'})
  return options
}

/** DSH accepts concrete local addresses. Resolve the legacy wildcard intent before passing it to any plugin. */
export function resolveConsoleHost(host: string, preferred?: string) {
  if (host !== '0.0.0.0') return host
  const addresses = consoleAddresses().map(row => row.value).filter(ip => ip !== '0.0.0.0' && ip !== '127.0.0.1')
  return addresses.find(ip => ip === preferred) ||
    addresses.find(ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) || addresses[0] || '127.0.0.1'
}
