import { createHash } from 'node:crypto'
import { REGISTRY_URL } from './catalog.ts'

export const MARKET_PROXIES = [
  { id: 'edgeone', label: 'EdgeOne', base: 'https://edgeone.gh-proxy.com/' },
  { id: 'hk', label: '香港', base: 'https://hk.gh-proxy.com/' },
  { id: 'ghproxy', label: 'GH Proxy', base: 'https://gh-proxy.com/' },
  { id: 'llkk', label: 'LLKK', base: 'https://gh.llkk.cc/' },
  { id: 'apifox', label: 'Apifox', base: 'https://web-proxy.apifox.cn/api/v1/request' },
]

interface Options { proxyEnabled?: boolean; proxies?: string[] }
export function proxyOptions(settings: Options = {}) {
  const proxies = MARKET_PROXIES.filter(p => !Array.isArray(settings.proxies) || settings.proxies.includes(p.id))
  return { proxyEnabled: settings.proxyEnabled !== false, proxies: proxies.map(p => p.id) }
}

export async function fetchMarketBytes(fetcher: typeof fetch, urls: string[], options: Options, kind: 'index' | 'archive', timeout: number, limit: number,
  validate: (bytes: Buffer) => void, onProgress?: (size: number) => void) {
  const stop = new AbortController()
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)])
  const request = async (url: string, init: RequestInit, verify: (bytes: Buffer) => Promise<void> | void) => {
    let response: Response
    try { response = await fetcher(url, { ...init, signal }) }
    catch (error) { throw new TypeError(error instanceof Error ? error.message : '网络请求失败') }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw Error('市场请求失败，HTTP ' + response.status)
    }
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > limit) throw Error('下载内容超过大小限制')
      chunks.push(chunk)
      onProgress?.(size)
    }
    const bytes = Buffer.concat(chunks)
    await verify(bytes)
    return bytes
  }
  const tasks: Promise<Buffer>[] = []
  const selected = proxyOptions(options)
  for (const url of new Set(urls)) {
    const direct = kind === 'index' && url === REGISTRY_URL ? url + '?refresh=' + Math.floor(Date.now() / 300_000) : url
    tasks.push(request(direct, { headers: { 'cache-control': 'no-cache' } }, validate))
    const target = new URL(url)
    if (!selected.proxyEnabled || !selected.proxies.length || target.protocol !== 'https:' || target.username || target.password || target.search ||
      !['github.com', 'raw.githubusercontent.com'].includes(target.hostname)) continue
    // ZIP 的摘要来自受信索引。第三方传回的索引必须与 GitHub 返回的 Git blob 摘要一致。
    let oid: Promise<string> | undefined
    const verify = kind === 'archive' ? validate : async (bytes: Buffer) => {
      if (target.hostname !== 'raw.githubusercontent.com') throw Error('无法核对该索引的来源')
      const [, owner, repo, ref, ...path] = target.pathname.split('/')
      oid ??= fetcher(`https://api.github.com/repos/${owner}/${repo}/contents/${path.join('/')}?ref=${ref}`, { signal })
        .then(async response => {
          if (!response.ok) throw Error('无法从 GitHub 核对索引版本')
          const data = await response.json() as { sha?: string }
          if (!data.sha) throw Error('GitHub 未返回索引摘要')
          return data.sha
        })
      const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
      if (blob !== await oid) throw Error('代理索引与 GitHub 清单不一致')
      validate(bytes)
    }
    for (const p of MARKET_PROXIES.filter(p => selected.proxies.includes(p.id))) {
      if (p.id === 'apifox') tasks.push(request(p.base, { method: 'POST', headers: { 'api-u': url, 'api-o0': 'method=GET', 'content-type': 'application/json' }, body: '{}' }, verify))
      else tasks.push(request(p.base + url, {}, verify))
    }
  }
  try { return await Promise.any(tasks) }
  catch (error) { throw error instanceof AggregateError ? error.errors[0] : error }
  finally { stop.abort() }
}
