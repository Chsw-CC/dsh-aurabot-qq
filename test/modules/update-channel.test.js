import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/state/normalize.ts'
import { createUpdateChecker, compareVersions } from '../../src/core/runtime/update.ts'

const pkg = { name: 'dsh-aurabot-qq', version: '2.0.0-beta.3' }
const repo = 'aureth-labs/dsh-aurabot'
test('未订阅时只提示正式版，旧配置的空值不再跟随已安装版本', async () => {
  assert.equal(normalize({}).update.unstable, false)
  for (const value of [null, false, 'true', true]) {
    assert.equal(normalize({ update: { unstable: value } }).update.unstable, value === true)
  }
  for (const version of ['2.0.0', '2.0.0-beta.3', '2.0.0-rc.1']) {
    const check = createUpdateChecker({
      pkg: { ...pkg, version },
      fetchImpl: async (url) =>
        url.includes('/v2/')
          ? Response.json({ ...pkg, version: '2.1.0-rc.1' })
          : Response.json([{ tag_name: 'v2.0.0' }]),
    })
    const result = await check()
    assert.equal(result.channel, 'latest')
    assert.equal(result.latest, '2.0.0')
  }
})

test('GitHub package.json 区分渠道、合并并发请求并校验发布包', async () => {
  let subscribed = false,
    stable = '1.7.0'
  const urls = []
  const check = createUpdateChecker({
    pkg,
    unstable: () => subscribed,
    fetchImpl: async (url) => {
      urls.push(url)
      if (url === 'https://api.github.com/repos/' + repo + '/releases?per_page=100')
        return Response.json([
          { tag_name: 'v' + stable },
          { tag_name: 'v2.4.0', draft: true },
          { tag_name: 'v2.3.0', prerelease: true },
          { tag_name: 'plugin-api-v2.0.0' },
          { tag_name: 'v3.0.0' },
        ])
      if (url === 'https://raw.githubusercontent.com/' + repo + '/v2/package.json')
        return Response.json({ ...pkg, version: '2.0.0-beta.10' })
      if (url === 'https://api.github.com/repos/' + repo + '/releases/tags/v2.0.0-beta.10')
        return Response.json({
          tag_name: 'v2.0.0-beta.10',
          assets: [
            {
              name: 'aurabot-2.0.0-beta.10.tgz',
              state: 'uploaded',
              browser_download_url: 'https://invalid.test',
            },
          ],
        })
      return new Response(null, { status: 404 })
    },
  })
  const [a, b] = await Promise.all([check(), check()])
  assert.deepEqual(a, b)
  assert.equal(a.newer, false)
  assert.equal(a.latest, '')
  assert.equal(urls.length, 2)
  subscribed = true
  const preview = await check()
  assert.equal(preview.latest, '2.0.0-beta.10')
  assert.equal(
    preview.download,
    'https://github.com/' + repo + '/releases/download/v2.0.0-beta.10/aurabot-2.0.0-beta.10.tgz',
  )
  stable = '2.0.0'
  assert.equal((await check()).latest, preview.latest)
  subscribed = false
  const next = await check({ force: true })
  assert.equal(next.latest, stable)
  assert.equal(next.newer, true)
  assert.equal(next.download, undefined)
  assert.ok(next.releases.endsWith('/releases'))
  assert(compareVersions('2.0.0-rc.1', '2.0.0-beta.10') > 0)
  assert.equal(compareVersions('2.0.0+local', '2.0.0'), 0)
})

test('GitHub 空渠道、故障、错误清单、仅有 v2 分支和强制重查', async () => {
  let response = () => new Response(null, { status: 404 })
  const check = createUpdateChecker({ pkg, unstable: () => true, fetchImpl: async (url) => response(url) })
  const force = () => check({ force: true })
  assert.match((await check()).message, /暂无可用版本/)
  response = () => new Response(null, { status: 503 })
  assert.equal((await force()).ok, false)
  response = () => Response.json({ name: 'other', version: '4.0.0' })
  assert.equal((await force()).ok, false)
  response = () => Response.json({ ...pkg, version: 'bad' })
  assert.equal((await force()).ok, false)
  response = () => Response.json({ ...pkg, version: '1.3.2' })
  assert.equal((await force()).ok, false)
  response = (url) =>
    url.includes('/v2/')
      ? Response.json({ ...pkg, version: '2.0.0-beta.4' })
      : new Response(null, { status: 404 })
  assert.equal((await force()).newer, true)
})
