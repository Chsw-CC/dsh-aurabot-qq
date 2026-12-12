import { existsSync, realpathSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { ROOT } from '../../../../src/core/support/util/root.ts'
import { dshHome } from '../../../../src/core/store/index.ts'
import { githubDownload } from '../../../../src/core/net/github-download.ts'

const name = 'dsh-aurabot-qq'
const version = '1.3.2'
const commit = '18a2f68f895d1181b11141731941523460db6ef5'
export const v1Spec = 'github:aureth-labs/dsh-aurabot#' + commit
// 与该提交的 Git 树逐文件比对过的 GitHub 源码包。镜像返回的其他内容不可安装。
const digest = '68f45bb1f3322e14cfd55348854543285bab087cc929abeb59cf351e531254d1'
const total = 17119499

async function downloadV1(mirrors, report) {
  let received = 0
  report({ phase: 'download', received, total })
  const archive = await githubDownload(
    { fetcher: fetch, mirrors, mirrorOnly: true },
    'https://github.com/aureth-labs/dsh-aurabot/archive/' + commit + '.tar.gz',
    { signal: AbortSignal.timeout(90000) },
    async (response) => {
      if (!response.ok || !response.body) throw Error('镜像下载失败')
      const chunks = []
      let bytes = 0
      for await (const chunk of response.body) {
        bytes += chunk.length
        if (bytes > total) throw Error('安装包大小异常')
        chunks.push(chunk)
        // 并行镜像只展示最快一条的进度，避免将多个下载量相加。
        if (bytes > received) {
          received = bytes
          report({ phase: 'download', received, total })
        }
      }
      const buf = Buffer.concat(chunks)
      if (bytes !== total || createHash('sha256').update(buf).digest('hex') !== digest)
        throw Error('V1 安装包校验失败')
      return buf
    },
  )
  // DSH 会把文件路径写入 profile，后续维护时仍要能找到它。
  const cache = join(dshHome(), 'cache', 'aurabot')
  mkdirSync(cache, { recursive: true })
  const file = join(cache, 'aurabot-' + commit + '.tgz')
  writeFileSync(file, archive)
  return file
}

export async function rollbackV1(ctx, mirrors, report, prepare = downloadV1) {
  const manager = ctx?.get?.('pluginManager', false)
  const installed = (await manager?.listBundles?.())?.find((row) => row.name === name)
  if (
    !installed?.installed || installed.availability !== 'profile' ||
    (!installed.version?.startsWith('2.') && installed.version !== version) ||
    process.env.AURABOT_DEV === '1'
  ) throw Error('源码或外部启动器无法自动回退，请关闭 V2 并启动原 V1。')

  const hmr = ctx.get('hmr', false)
  const profile = process.env.DSH_PROFILE || 'web'
  const profileDir = join(dshHome(), 'profiles', profile)
  const dir = join(profileDir, 'node_modules', name)
  const bin = process.argv[1]
  if (hmr && (!/^[\w-][\w.-]*$/.test(profile) || !/[\\/]dsh[\\/]lib[\\/]bin\.js$/.test(bin) ||
      !existsSync(dir) || realpathSync(dir) !== realpathSync(ROOT)))
    throw Error('无法确认当前 DSH 安装位置，请从原启动器恢复 V1。')

  if (installed.version !== version) {
    const file = await prepare(mirrors, report)
    report({ phase: 'install' })
    if (!hmr) {
      const result = await manager.installBundle(file, { enabled: true, expected: { name, version } })
      if (!['applied', 'restart-required'].includes(result?.application))
        throw Error('DSH 未能安装 V1。')
      return { restart: result.application === 'restart-required' }
    }
    await promisify(execFile)(
      process.execPath,
      [bin, 'plugin', '--profile', profile, 'add', file, '--ignore-scripts'],
      { windowsHide: true, timeout: 180000 },
    )
  }
  report({ phase: 'verify' })
  const actual = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  if (actual.name !== name || actual.version !== version ||
      ['src/host.js', 'client/client.js', 'cordis.patch.yml', 'assets/dafeiyu.jpg'].some(f => !existsSync(join(dir, f))))
    throw Error('V1 安装结果不符')
  report({ phase: 'reload' })
  try {
    const result = await hmr.runExclusive(() => hmr.reconcileProfile(['aurabot']))
    return { restart: !!(result?.restartReason || result?.pending?.some(row => row.url?.includes('/dsh-aurabot-qq/'))) }
  } catch {
    return { restart: true }
  }
}
