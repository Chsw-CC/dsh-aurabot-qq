export const GITHUB_MIRRORS = [
  { id: 'edgeone', label: 'EdgeOne', base: 'https://edgeone.gh-proxy.com/' },
  { id: 'hk', label: '香港', base: 'https://hk.gh-proxy.com/' },
  { id: 'ghproxy', label: 'GH Proxy', base: 'https://gh-proxy.com/' },
  { id: 'llkk', label: 'LLKK', base: 'https://gh.llkk.cc/' },
  { id: 'apifox', label: 'Apifox', base: 'https://web-proxy.apifox.cn/api/v1/request' },
]

export interface GithubMirrorOptions {
  proxyEnabled?: boolean
  proxies?: string[]
}
export function proxyOptions(settings: GithubMirrorOptions = {}) {
  const proxies = GITHUB_MIRRORS.filter(
    (p) => !Array.isArray(settings.proxies) || settings.proxies.includes(p.id),
  )
  return { proxyEnabled: settings.proxyEnabled !== false, proxies: proxies.map((p) => p.id) }
}
