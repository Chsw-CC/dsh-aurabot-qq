import { createPluginScope } from '../../src/core/module/context/scope.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../packages/modules/http/index.ts'

const url = 'https://raw.githubusercontent.com/example/repo/main/data.json'
function fixture(t, fetcher, mirrors = ['hk', 'edgeone']) {
  const config = { rules: [] }
  const github = { proxies: mirrors }
  let service
  const lifetime = new AbortController()
  t.after(() => lifetime.abort())
  apply({
    scope: createPluginScope(lifetime.signal),
    config,
    root: { config: { github } },
    on(event, fn) {
      if (event === 'dispose') t.after(fn)
    },
    provide(_, value) {
      service = value
    },
  })
  t.mock.method(globalThis, 'fetch', fetcher)
  return { client: service.client('test', 'test'), service, config, github }
}
const pending = (signal) =>
  new Promise((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
  )

for (const direct of [true, false]) {
  test((direct ? '官方' : '镜像') + '先返回有效文件，取消其余线路', async (t) => {
    const requests = new Map()
    const { client } = fixture(t, async (address, { signal }) => {
      requests.set(address, signal)
      if (address.startsWith('https://edgeone.')) return new Response('{')
      if ((address === url) === direct) return Response.json({ direct })
      return pending(signal)
    })
    const reply = await client.get(url)
    assert.equal(reply.bodyUsed, false)
    assert.deepEqual(await reply.json(), { direct })
    assert.equal(requests.size, 3)
    assert.equal([...requests.values()].filter((s) => s.aborted).length, 2)
  })
}
test('错误页、空正文、截断和伪 ZIP 不能赢得下载', async (t) => {
  const { client } = fixture(
    t,
    async (address) => {
      if (address.startsWith('https://raw.githubusercontent.com/'))
        return new Response(null, { status: 404 })
      if (address.includes('edgeone.')) return new Response('')
      if (address.includes('hk.')) return new Response('<!doctype html><title>访问受限</title>')
      if (address.includes('gh.llkk'))
        return new Response('PK', { headers: { 'content-length': '32' } })
      return new Response('{"error":"missing"}', {
        headers: { 'content-type': 'application/json' },
      })
    },
    ['edgeone', 'hk', 'llkk', 'ghproxy'],
  )
  await assert.rejects(client.get(url.replace('data.json', 'app.zip')), /404/)
})
test('禁用镜像、私有请求和非文件请求只访问原 URL', async (t) => {
  const calls = []
  const { client, config, github } = fixture(t, async (address) => {
    calls.push(address)
    return new Response(null, { status: 304 })
  })
  for (const [address, options] of [
    [url, { method: 'HEAD' }],
    [url, { method: 'POST' }],
    [url, { headers: { Authorization: 'Bearer private' } }],
    [url, { headers: { Cookie: 'session=private' } }],
    [url, { headers: { Range: 'bytes=0-10' } }],
    [url + '?token=private', {}],
    ['https://github.com/example/repo/issues', {}],
    ['https://api.github.com/repos/example/repo', {}],
    ['https://example.org/file.json', {}],
  ]) {
    assert.equal((await client.fetch(address, options)).status, 304)
    assert.equal(calls.pop(), address)
    assert.equal(calls.length, 0)
  }
  config.githubProxy = false
  await client.get(url)
  config.githubProxy = true
  github.proxyEnabled = false
  await client.get(url)
  github.proxyEnabled = true
  github.proxies = []
  await client.get(url)
  assert.deepEqual(calls, [url, url, url])
})
test('调用方取消下载会终止包括 Apifox 在内的所有请求', async (t) => {
  const controller = new AbortController()
  const requests = []
  const { client } = fixture(
    t,
    async (address, init) => {
      requests.push({ address, ...init })
      return pending(init.signal)
    },
    ['apifox'],
  )
  const download = client.get(url, { signal: controller.signal })
  controller.abort()
  await assert.rejects(download, { name: 'AbortError' })
  assert.equal(requests.length, 2)
  assert.ok(requests.every((r) => r.signal.aborted))
  assert.equal(requests[1].method, 'POST')
  assert.equal(requests[1].headers.get('api-u'), url)
})

test('GitHub blob 的 raw 下载丢弃返回 JSON 错误页的镜像', async (t) => {
  const address = 'https://github.com/example/repo/blob/main/test.png?raw=true'
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
  const { client } = fixture(t, async (link) => {
    if (link !== address) return Response.json({ error: 'unavailable' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    return new Response(bytes)
  })
  assert.deepEqual(Buffer.from(await (await client.get(address)).arrayBuffer()), bytes)
})

test('停用 HTTP 调用插件时，仅取消该实例正在等待的请求', async (t) => {
  const observed = []
  const { service } = fixture(t, async (_, { signal }) => {
    observed.push(signal)
    return pending(signal)
  })
  const first = new AbortController(),
    second = new AbortController()
  const clients = [first, second].map((lifetime, i) =>
    service.client('lookup', 'lookup-' + i, undefined, {}, 'lookup', lifetime.signal),
  )
  const requests = clients.map((client) => client.get('https://example.com/resource'))
  first.abort()
  await assert.rejects(requests[0], { name: 'AbortError' })
  assert.equal(observed[1].aborted, false)
  second.abort()
  await assert.rejects(requests[1], { name: 'AbortError' })
})

test('显式 Apifox 使用所选客户端并保留上游状态和取消信号', async () => {
  const { createHttpClient } = await import('../../src/core/module/context/http-client.ts')
  const stop = new AbortController()
  let options
  const http = createHttpClient({ fetch: async (address, init) => {
    assert.match(address, /web-proxy.apifox.cn/)
    options = init
    return new Response('slow', { headers: { 'api-s': '429' } })
  } })
  const response = await http.apifox(new Request(url), { signal: stop.signal })
  assert.equal(response.status, 429)
  assert.equal(options.headers.get('api-u'), url)
  assert.equal(await response.text(), 'slow')
  stop.abort()
  assert.ok(options.signal.aborted)
  await assert.rejects(http.apifox(url, { headers: { Authorization: 'secret' } }), /凭据/)
})

test('Apifox 将目标请求头编码进 api-h0，并还原真实上游响应', async () => {
  const { apifoxFetch } = await import('../../src/core/net/apifox.ts')
  let outer
  const send = async (_, init) => {
    outer = init
    return new Response('limited', { headers: {
      'api-o0': 'statusCode=429, statusText=Too Many Requests, session=ignored',
      'api-h0': 'Content-Type=application/json%3B charset%3Dutf-8, Retry-After=60',
      'api-h1': 'X-Note=one%2Ctwo%3Dthree',
      'content-type': 'text/plain',
    } })
  }
  const response = await apifoxFetch(send, url, {
    headers: { Accept: 'application/json', 'X-Test': 'a,b=1%20' },
  })
  assert.equal(outer.method, 'POST')
  assert.equal(outer.headers.get('api-o0'), 'method=GET')
  assert.equal(outer.headers.get('x-test'), null)
  assert.match(outer.headers.get('api-h0'), /x-test=a%2Cb%3D1%2520/)
  assert.equal(outer.body, undefined)
  assert.equal(response.status, 429)
  assert.equal(response.ok, false)
  assert.equal(response.headers.get('retry-after'), '60')
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8')
  assert.equal(response.headers.get('x-note'), 'one,two=three')
  assert.equal(response.headers.get('api-o0'), null)
  assert.equal(await response.text(), 'limited')
  await apifoxFetch(send, new Request(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"demo":true}',
  }))
  assert.equal(outer.headers.get('api-o0'), 'method=PUT')
  assert.equal(new TextDecoder().decode(outer.body), '{"demo":true}')
  await assert.rejects(apifoxFetch(send, url, { headers: { 'api-h0': 'cookie=secret' } }), /凭据/)
})
