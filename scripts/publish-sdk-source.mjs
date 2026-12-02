import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions } from '../src/core/runtime/update.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const remote = git(root, 'remote', 'get-url', '--push', 'origin')
const latest = 'refs/heads/plugin-api-latest'
const scratch = await mkdtemp(join(tmpdir(), 'aurabot-sdk-release-'))
try {
  const dir = join(scratch, 'source')
  execFileSync(process.execPath, ['scripts/export-sdk-source.mjs', dir], { cwd: root, stdio: 'inherit' })
  const { version } = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  git(dir, 'init', '--quiet')
  git(dir, 'fetch', '--quiet', '--no-tags', remote, latest)
  const previous = JSON.parse(git(dir, 'show', 'FETCH_HEAD:package.json')).version
  if (compareVersions(version, previous) <= 0) throw Error('SDK 版本须高于已发布的 ' + previous)
  git(dir, 'reset', '--mixed', 'FETCH_HEAD')
  git(dir, 'add', '-A')
  git(dir, 'update-index', '--chmod=+x', 'scripts/build-plugin-sdk.mjs')
  git(dir, 'commit', '--quiet', '-m', 'Publish plugin API ' + version)
  git(dir, 'push', '--atomic', remote, 'HEAD:' + latest, 'HEAD:refs/tags/plugin-api-v' + version)
  console.log('已发布 plugin-api-v' + version + ' 并同步 plugin-api-latest')
} finally {
  await rm(scratch, { recursive: true, force: true })
}
