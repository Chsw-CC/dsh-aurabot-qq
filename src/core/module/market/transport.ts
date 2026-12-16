import { createHash } from 'node:crypto'
import { PAGES_URL, REGISTRY_URL } from './catalog.ts'

import { updateFetch, updateJson } from '../../net/update-fetch.ts'
import { githubDownload, type DownloadFetch } from '../../net/github-download.ts'
import type { GithubMirrorOptions } from '../../config/github-mirrors.ts'
export { proxyOptions } from '../../config/github-mirrors.ts'

export async function fetchMarketBytes(
  fetcher: DownloadFetch,
  urls: string[],
  options: GithubMirrorOptions,
  kind: 'index' | 'archive',
  timeout: number,
  limit: number,
  validate: (bytes: Buffer) => void,
  onProgress?: (size: number) => void,
) {
  const stop = new AbortController()
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)])
  const request = updateFetch(fetcher)
  const network: DownloadFetch = async (url, init) => {
    try {
      return await request(url, init)
    } catch (error) {
      throw new TypeError(error instanceof Error ? error.message : '网络请求失败')
    }
  }
  const read = async (response: Response, verify: (bytes: Buffer) => Promise<void> | void) => {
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
    if (!bytes.length) throw Error('市场返回空内容')
    await verify(bytes)
    return bytes
  }
  const tasks: Promise<Buffer>[] = []
  for (const url of new Set(urls)) {
    const direct =
      kind === 'index' && (url === REGISTRY_URL || url === PAGES_URL)
        ? url + '?refresh=' + Date.now()
        : url
    const target = new URL(url)

    let oid: Promise<string> | undefined
    const verify =
      kind === 'archive'
        ? validate
        : async (bytes: Buffer) => {
            validate(bytes)
            if (target.hostname !== 'raw.githubusercontent.com') throw Error('无法核对该索引的来源')
            const [, owner, repo, ref, ...path] = target.pathname.split('/')
            oid ??= updateJson(
              `https://api.github.com/repos/${owner}/${repo}/contents/${path.join('/')}?ref=${ref}`,
              signal,
              options,
              fetcher,
            ).then((data: { sha?: string }) => {
              if (!data.sha) throw Error('GitHub 未返回索引摘要')
              return data.sha
            })
            const blob = createHash('sha1')
              .update('blob ' + bytes.length + '\0')
              .update(bytes)
              .digest('hex')
            if (blob !== (await oid)) throw Error('代理索引与 GitHub 清单不一致')
          }
    tasks.push(
      githubDownload(
        {
          fetcher: network,
          mirrors: options,
          mirrorOnly:
            options.proxyEnabled !== false &&
            ['raw.githubusercontent.com', 'github.com', 'codeload.github.com'].includes(
              target.hostname,
            ),
        },
        url,
        { headers: { 'cache-control': 'no-cache' }, signal },
        (response, mirrored) => read(response, mirrored ? verify : validate),
        direct,
      ),
    )
  }
  try {
    return await Promise.any(tasks)
  } catch (error) {
    throw error instanceof AggregateError ? error.errors[0] : error
  } finally {
    stop.abort()
  }
}
