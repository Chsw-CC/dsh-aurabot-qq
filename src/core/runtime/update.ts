const VERSION = /^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z.-]+)?$/i

export function compareVersions(a: string, b: string) {
  const parts = (v: string) =>
    String(v ?? '')
      .split('+', 1)[0]
      .match(/^(\d+)\.(\d+)\.(\d+)(?:-(.*))?$/)
  const left = parts(a),
    right = parts(b)
  if (!left || !right) return 0
  for (let i = 1; i <= 3; i++) {
    const diff = Number(left[i]) - Number(right[i])
    if (diff) return diff
  }
  if (!left[4] || !right[4]) return Number(!left[4]) - Number(!right[4])
  const x = left[4].split('.'),
    y = right[4].split('.')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue
    const xn = /^\d+$/.test(x[i]),
      yn = /^\d+$/.test(y[i])
    if (xn && yn) return Number(x[i]) - Number(y[i])
    if (xn !== yn) return xn ? -1 : 1
    return x[i] < y[i] ? -1 : 1
  }
  return x.length - y.length
}

export const wantsUnstable = (choice: unknown, version: string) =>
  typeof choice === 'boolean' ? choice : version.split('+')[0].includes('-')

interface Options {
  pkg: { name: string; version: string }
  log?: { debug(...args: unknown[]): void }
  fetchImpl?: typeof fetch
  unstable?: () => boolean | null
}
interface Release {
  ok: boolean
  current: string
  latest: string
  newer: boolean
  channel: string
  message?: string
  download?: string
  releases?: string
}

export function createUpdateChecker({
  pkg,
  log,
  fetchImpl = fetch,
  unstable = () => null,
}: Options) {
  const cache = new Map<boolean, { until: number; value: Promise<Release> }>()
  async function lookup(preview: boolean): Promise<Release> {
    const result = {
      current: pkg.version,
      latest: '',
      newer: false,
      channel: preview ? 'preview' : 'latest',
    }
    const repo = 'aureth-labs/dsh-aurabot-qq'
    const signal = AbortSignal.timeout(8000)
    async function manifest() {
      const response = await fetchImpl(
        'https://raw.githubusercontent.com/' + repo + '/v2/package.json',
        { signal, headers: { 'Cache-Control': 'no-cache' } },
      )
      if (response.status === 404) return ''
      if (!response.ok) throw Error('HTTP ' + response.status)
      const { name, version } = (await response.json()) as { name?: string; version?: string }
      if (
        name !== pkg.name ||
        typeof version !== 'string' ||
        !version.startsWith('2.') ||
        !VERSION.test(version)
      )
        throw Error('无效的框架 package.json')
      return version
    }
    try {
      const version = await manifest()
      if (!version) return { ...result, ok: true, message: 'GitHub 暂无可用版本' }
      let latest = version
      // v2 可能已在开发下一个预览版，正式渠道只接受已发布的 V2 正式标签。
      if (!preview && wantsUnstable(null, version)) {
        const response = await fetchImpl(
          'https://api.github.com/repos/' + repo + '/releases?per_page=100',
          { signal, headers: { 'Cache-Control': 'no-cache' } },
        )
        if (!response.ok) throw Error('HTTP ' + response.status)
        const releases = (await response.json()) as {
          tag_name: string
          draft: boolean
          prerelease: boolean
        }[]
        latest = releases
          .filter((r) => !r.draft && !r.prerelease && /^v2\.\d+\.\d+$/.test(r.tag_name))
          .map((r) => r.tag_name.slice(1))
          .sort(compareVersions)
          .at(-1) ?? ''
        if (!latest)
          return { ...result, ok: true, message: 'GitHub 暂无正式版，可在安全防护中订阅测试版' }
      }
      const newer = compareVersions(latest, pkg.version) > 0
      const release: Release = { ...result, ok: true, latest, newer }
      if (!newer) return release
      release.releases = 'https://github.com/' + repo + '/releases'
      const tag = 'v' + latest
      const filename = 'aurabot-' + latest + '.tgz'
      try {
        const metadata = await fetchImpl(
          'https://api.github.com/repos/' + repo + '/releases/tags/' + tag,
          {
            signal: AbortSignal.timeout(5000),
            headers: { 'Cache-Control': 'no-cache' },
          },
        )
        if (metadata.ok) {
          const data = (await metadata.json()) as {
            tag_name?: string
            draft?: boolean
            assets?: { name: string; state: string }[]
          }
          if (
            data.tag_name === tag &&
            !data.draft &&
            data.assets?.some((asset) => asset.name === filename && asset.state === 'uploaded')
          )
            release.download = release.releases + '/download/' + tag + '/' + filename
        }
      } catch (error) {
        log?.debug('GitHub 发布包暂不可用', String(error))
      }
      return release
    } catch (error) {
      log?.debug('GitHub 版本检查失败', String(error))
      return { ...result, ok: false, message: '无法读取 GitHub 版本信息' }
    }
  }
  return async function check({ force = false } = {}) {
    const preview = wantsUnstable(unstable(), pkg.version)
    const old = cache.get(preview)
    if (old && (old.until === Infinity || (!force && old.until > Date.now()))) return old.value
    const entry = { until: Infinity, value: lookup(preview) }
    cache.set(preview, entry)
    const result = await entry.value
    entry.until =
      Date.now() + (result.ok && (!result.newer || result.download) ? 6 * 3600_000 : 60_000)
    return result
  }
}

export function changelogSection(text: string, version: string) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => line.match(/^##\s+v?([^\s]+)(?:\s|$)/)?.[1] === version)
  if (start < 0) return ''
  const end = lines.findIndex((line, i) => i > start && /^##\s/.test(line))
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim()
}
