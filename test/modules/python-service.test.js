import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { tmpdir } from 'node:os'
import { ServiceRegistry } from '../../src/core/service/registry.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'
import { edgeInstalled, installEdge } from '../../packages/modules/voice/tts/index.ts'
import { apply } from '../../packages/modules/python/index.ts'
import { normalize } from '../../src/core/config/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

function setup(config = {}) {
  let service
  let status
  const health = apply({
    config,
    provide(name, api) {
      assert.equal(name, 'python')
      service = api
    },
    scope: { run: (fn, signal) => fn(signal || new AbortController().signal) },
    server: {
      post: (_, handler) => {
        status = handler
      },
      body: async (req) => req,
    },
  })
  return { service, status, health }
}

test('旧自主计划路径迁移一次，保留 Python 服务显式设置', () => {
  const ext = { autotelic: { pythonBin: 'previous' } }
  assert.equal(normalize({ ext }).ext.python.executable, 'previous')
  assert.equal(normalize({ ext: { ...ext, python: { executable: '' } } }).ext.python.executable, '')
})

test('明确指定失效解释器时不会退回宿主；拒绝相对环境目录', async () => {
  const { service } = setup()
  assert.equal(service.detect({ executable: process.execPath }), null)
  assert.equal(service.detect({ executable: 'aurabot-missing-python-for-test' }), null)
  await assert.rejects(service.prepare('relative'), /绝对路径/)
})

test('检测真实解释器、版本和模块，准备并复用独立虚拟环境', async (t) => {
  const { service, status, health } = setup()
  const host = service.detect({ modules: ['json', 'aurabot_missing_module', 'ensurepip'] })
  if (!host) return t.skip('此宿主没有 Python 3')
  assert.ok(isAbsolute(host.path))
  assert.match(host.version, /^3\.\d+\.\d+$/)
  assert.equal(host.modules.json, true)
  assert.equal(host.modules.aurabot_missing_module, false)
  assert.equal(health.checkService(), true)
  assert.equal((await status({ force: true })).path, host.path)
  if (!host.modules.ensurepip) return t.skip('此宿主缺少 venv 的 ensurepip 组件')
  const root = mkdtempSync(join(tmpdir(), 'aurabot-python-'))
  t.after(() => cleanupDir(root))
  const dir = join(root, 'plugin env')
  const bin = await service.prepare(dir, { version: host.version })
  assert.notEqual(bin, host.path)
  assert.equal(service.detect({ executable: bin }).version, host.version)
  assert.equal(await service.prepare(dir), bin)
})

test('消费者按运行时注册状态访问 ctx.python，Edge TTS 通过服务读取插件环境', async (t) => {
  const services = new ServiceRegistry()
  const ctx = createPluginContext(
    {
      id: 'consumer',
      log: {},
      http: {},
      onDispose(fn) {
        t.after(fn)
        return fn
      },
    },
    { services },
  )
  assert.equal(ctx.python, null)
  assert.equal((await installEdge(null, ctx.python)).ok, false)
  const remove = services.provide('python', {
    detect({ executable, modules, userSite }) {
      if (executable === undefined) {
        assert.equal(userSite, true)
        return null
      }
      assert.ok(isAbsolute(executable))
      assert.deepEqual(modules, ['edge_tts'])
      return { path: executable, version: '3.12.9', modules: { edge_tts: true } }
    },
    async prepare(directory, { signal }) {
      assert.ok(signal instanceof AbortSignal)
      return directory
    },
  })
  assert.ok(edgeInstalled(ctx.python))
  assert.equal(await ctx.python.prepare(tmpdir()), tmpdir())
  remove()
  assert.equal(ctx.python, null)
})
