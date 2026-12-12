import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { cleanupDir } from '../helpers/cleanup.js'
import { githubDownload } from '../../src/core/net/github-download.ts'
import { registerAvatarRoutes } from '../../packages/app/panel/platform/avatar.ts'
import { rollbackV1 } from '../../packages/app/panel/system/v1-rollback.ts'

test('回退仅访问选中的镜像，失败时不直连 GitHub', async () => {
  const seen = []
  const transport = {
    mirrorOnly: true,
    mirrors: { proxies: ['hk'] },
    fetcher: async (url) => { seen.push(url); throw Error('offline') },
  }
  const url = 'https://github.com/aureth-labs/dsh-aurabot/archive/test.tar.gz'
  await assert.rejects(githubDownload(transport, url, {}, () => {}), /offline/)
  transport.mirrors.proxies = []
  await assert.rejects(githubDownload(transport, url, {}, () => {}), /镜像/)
  assert.deepEqual(seen, ['https://hk.gh-proxy.com/' + url])
})

test('镜像包校验失败时不调用插件安装器', async (t) => {
  const previous = process.env.AURABOT_DEV
  process.env.AURABOT_DEV = '0'
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DEV
    else process.env.AURABOT_DEV = previous
  })
  const install = t.mock.fn()
  const manager = {
    listBundles: () => [{ installed: true, name: 'dsh-aurabot-qq', version: '2.0.0', availability: 'profile' }],
    installBundle: install,
  }
  const ctx = { get: key => key === 'pluginManager' ? manager : null }
  t.mock.method(globalThis, 'fetch', async () => new Response('bad'))
  const updates = []
  await assert.rejects(rollbackV1(ctx, { proxies: ['hk'] }, p => updates.push(p)), /校验/)
  assert.equal(updates.at(-1).received, 3)
  assert.equal(install.mock.callCount(), 0)
})

test('切换插件安装目录后仍可读取仓库的默认头像', (t) => {
  const ROOT = mkdtempSync(join(tmpdir(), 'aurabot-avatar-'))
  t.after(() => cleanupDir(ROOT))
  const routes = {}
  const file = join(ROOT, 'data', 'assets', 'dafeiyu.jpg')
  const portrait = readFileSync(new URL('../../data/assets/dafeiyu.jpg', import.meta.url))
  mkdirSync(join(ROOT, 'data', 'assets'), { recursive: true })
  writeFileSync(file, portrait)
  const http = {
    route: (path, fn) => { routes[path] = fn },
    query: () => ({ default: '1' }),
    send: (_, code, data, type) => {
      assert.equal(code, 200)
      assert.equal(type, 'image/jpeg')
      assert.deepEqual(data, portrait)
    },
  }
  registerAvatarRoutes({ http, ROOT })
  unlinkSync(file)
  return routes['/avatar']({})
})
