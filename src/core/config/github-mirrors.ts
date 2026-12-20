export const GITHUB_MIRRORS = [
  { id: 'edgeone', label: 'EdgeOne', base: 'https://edgeone.gh-proxy.com/' },
  { id: 'hk', label: '香港', base: 'https://hk.gh-proxy.com/' },
  { id: 'ghproxy', label: 'GH Proxy', base: 'https://gh-proxy.com/' },
  { id: 'llkk', label: 'LLKK', base: 'https://gh.llkk.cc/' },
]

export interface GithubMirrorOptions {
  proxyEnabled?: boolean
  proxies?: string[]
}
export function proxyOptions(settings: GithubMirrorOptions = {}) {
  const proxies = GITHUB_MIRRORS.filter(
    (p) => !Array.isArray(settings.proxies) || settings.proxies.includes(p.id),
  )
  const ids = proxies.map((p) => p.id)
  if (!Array.isArray(settings.proxies) || settings.proxies.includes('apifox')) ids.push('apifox')
  return { proxyEnabled: settings.proxyEnabled !== false, proxies: ids }
}
