import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createMediaCache,
  elementBytes,
  extractQqFileIdFromUrl,
  MEDIA_CACHE_MAX_BYTES,
  MEDIA_CACHE_MAX_FILE_BYTES,
  MEDIA_CACHE_TTL_MS,
  mediaCacheKeys,
} from '../../src/core/net/index.ts'
import { fromOneBot } from '../../packages/adapters/qq/onebot-v11/src/element.ts'

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'aurabot-media-cache-'))
}

test('默认媒体缓存参数为 200MB 上限、10MB 单文件上限、24h TTL', () => {
  assert.equal(MEDIA_CACHE_MAX_BYTES, 200 * 1024 * 1024)
  assert.equal(MEDIA_CACHE_MAX_FILE_BYTES, 10 * 1024 * 1024)
  assert.equal(MEDIA_CACHE_TTL_MS, 24 * 60 * 60 * 1000)
})

test('有界 LRU 缓存按最近使用淘汰、遵守单文件上限与 24h TTL', (t) => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cache = createMediaCache({
    dir,
    maxBytes: 2500,
    maxFileBytes: 1500,
    ttlMs: 10_000,
  })

  const a = Buffer.alloc(1000, 1)
  const b = Buffer.alloc(1000, 2)
  const c = Buffer.alloc(1000, 3)
  const tooBig = Buffer.alloc(2000, 4)

  assert.equal(cache.put(['url:https://a'], a, 1000), true)
  assert.equal(cache.put(['url:https://b'], b, 2000), true)
  assert.equal(cache.put(['url:https://big'], tooBig, 2500), false)

  assert.deepEqual(cache.get(['url:https://a'], 3000), a)

  assert.equal(cache.put(['url:https://c'], c, 4000), true)
  assert.equal(cache.get(['url:https://b'], 4100), undefined)
  assert.deepEqual(cache.get(['url:https://a'], 4100), a)
  assert.deepEqual(cache.get(['url:https://c'], 4100), c)
  assert.equal(cache.stats(4100).totalBytes <= 2500, true)

  assert.equal(cache.get(['url:https://a'], 12_000), undefined)
  assert.equal(cache.get(['url:https://c'], 15_000), undefined)
})

test('QQ 富媒体链接 rkey 变化时可通过 fileid 别名命中缓存，且 fromOneBot 保留 fileId', () => {
  const url1 =
    'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhRabc123&rkey=OLD_RKEY&spec=0'
  const url2 =
    'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhRabc123&rkey=NEW_RKEY&spec=0'
  assert.equal(extractQqFileIdFromUrl(url1), 'EhRabc123')
  assert.equal(mediaCacheKeys({ attrs: { url: url1 } }).includes('fid:EhRabc123'), true)
  assert.equal(mediaCacheKeys({ attrs: { url: url2 } }).includes('fid:EhRabc123'), true)

  const parsed = fromOneBot([
    { type: 'image', data: { url: url1, file: 'demo.jpg', file_id: 'EhRabc123' } },
  ])
  assert.equal(parsed[0].attrs.fileId, 'EhRabc123')
})

test('elementBytes 优先命中短效缓存；缓存未命中且原链过期时自动走 get_image 兜底并回填缓存', async (t) => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cache = createMediaCache({ dir, maxBytes: 1024 * 1024, ttlMs: 60_000 })
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const expiredUrl =
    'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhRfallback99&rkey=EXPIRED&spec=0'

  let getImageCalls = 0
  const bot = {
    async internal(action, params) {
      if (action === 'get_image') {
        getImageCalls++
        if (params?.file_id === 'EhRfallback99' || params?.file === 'img99.jpg') {
          return { base64: png.toString('base64') }
        }
      }
      return {}
    },
  }

  const failingFetch = async () => new Response('gone', { status: 404 })

  const first = await elementBytes(
    { attrs: { url: expiredUrl, file: 'img99.jpg', fileId: 'EhRfallback99' } },
    bot,
    { mediaCache: cache, cache: true, fetchImpl: failingFetch },
  )
  assert.deepEqual(first, png)
  assert.equal(getImageCalls, 1)

  const second = await elementBytes(
    { attrs: { url: expiredUrl.replace('EXPIRED', 'EXPIRED2'), fileId: 'EhRfallback99' } },
    bot,
    { mediaCache: cache, cache: true, fetchImpl: failingFetch },
  )
  assert.deepEqual(second, png)
  assert.equal(getImageCalls, 1)
})

test('elementBytes 全部链路失败时透出完整失败原因而不吞错', async (t) => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cache = createMediaCache({ dir })
  const bot = {
    async internal() {
      throw new Error('get_image unsupported')
    },
  }
  await assert.rejects(
    () =>
      elementBytes({ attrs: { url: 'https://qpic.cn/expired.png', file: 'missing.png' } }, bot, {
        mediaCache: cache,
        cache: true,
        fetchImpl: async () => new Response('expired', { status: 403 }),
      }),
    (err) => {
      assert.match(err.message, /HTTP 403/)
      assert.match(err.message, /get_image unsupported/)
      return true
    },
  )
})
