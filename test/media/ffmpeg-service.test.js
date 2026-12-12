import { createPluginScope } from '../../src/core/module/context/scope.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { isAbsolute } from 'node:path'
import { apply } from '../../packages/modules/ffmpeg/index.ts'

test('媒体工具优先使用本机程序，点下载也不会覆盖本机 FFmpeg', async (t) => {
  const routes = new Map()
  let service
  const lifetime = new AbortController()
  const probe = apply({
    root: { config: { local: {} } },
    provide: (_, value) => {
      service = value
    },
    scope: createPluginScope(lifetime.signal),
    server: { get: (k, f) => routes.set(k, f), post: (k, f) => routes.set(k, f) },
  })
  t.after(() => lifetime.abort())
  const status = routes.get('/ffmpeg/status')()
  assert.equal(probe.checkService(), Boolean(status.path))
  if (!status.path) {
    assert.equal(service.path(), '')
    await assert.rejects(service.run(['-version']), /未找到/)
    return
  }
  assert.ok(isAbsolute(status.path))
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => {
    throw Error('本机已安装，不应下载')
  }
  try {
    assert.equal((await routes.get('/ffmpeg/install')()).path, status.path)
    await probe.testService()
    const { stdout } = await service.run(['-version'])
    assert.match(stdout.toString(), /^ffmpeg version/i)
    await assert.rejects(service.run([1]), /参数/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
