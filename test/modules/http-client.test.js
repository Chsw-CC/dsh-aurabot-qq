import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHttpClient } from '../../src/core/module/context/http-client.ts'

test('scoped HTTP uses the supplied transport for data, headers, errors and cancellation', async (t) => {
  const server = createServer(async (req, res) => {
    if (req.url === '/wait') return
    const parts = []
    for await (const part of req) parts.push(part)
    res.writeHead(req.url === '/missing' ? 404 : 200, {
      'content-type': 'application/json',
      'x-test': 'ok',
    })
    res.end(
      JSON.stringify({
        url: req.url,
        method: req.method,
        value: Buffer.concat(parts).toString(),
        caller: req.headers['x-caller'],
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    return new Promise((resolve) => server.close(resolve))
  })
  const provider = new AbortController()
  const client = createHttpClient({ fetch, providerSignal: provider.signal }).extend({
    baseURL: 'http://127.0.0.1:' + server.address().port,
    headers: { 'x-caller': 'test' },
  })
  assert.deepEqual(await client.post('/items', { id: 1 }, { params: { page: 2 } }), {
    url: '/items?page=2',
    method: 'POST',
    value: '{"id":1}',
    caller: 'test',
  })
  assert.equal((await client.head('/')).get('x-test'), 'ok')
  await assert.rejects(client.get('/missing'), (e) => e.response.status === 404)
  await assert.rejects(client.get('/wait', { timeout: 50 }), { name: 'TimeoutError' })
  const waiting = client.get('/wait')
  provider.abort()
  await assert.rejects(waiting, { name: 'AbortError' })
  await assert.rejects(client.get('/'), { name: 'AbortError' })
})
