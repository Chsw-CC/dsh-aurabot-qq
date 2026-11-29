import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { apply } from '../../packages/modules/http/index.ts'
import { createPluginContext } from '../../src/core/module/context/plugin-context.ts'

test('HTTP 直连和按实例走代理各自独立，插件停用会释放代理', async t => {
  let tunnels = 0
  const echo = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    res.end(req.method + ':' + Buffer.concat(chunks))
  }).listen(0, '127.0.0.1')
  await once(echo, 'listening')
  const port = echo.address().port
  const proxy = createServer()
  proxy.on('connect', (_req, client, head) => {
    tunnels++
    const upstream = connect(port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      upstream.write(head)
      upstream.pipe(client).pipe(upstream)
    })
    client.on('close', () => upstream.destroy())
    upstream.on('error', () => client.destroy())
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  let service, dispose
  t.after(() => { dispose?.(); echo.closeAllConnections(); echo.close(); proxy.close() })
  apply({config: {rules: [{ plugin: 'demo@second', proxy: 'http://127.0.0.1:' + proxy.address().port }]},
    on() {}, effect(fn) { dispose = fn }, provide(_name, impl) { service = impl }})
  const plugin = instanceId => createPluginContext({id: 'demo', instanceId, log: {}, settings: () => ({}), http: {}},
    {services: { get: () => service, require: () => service }})
  const url = 'http://127.0.0.1:' + port
  assert.equal(await (await plugin('demo').http.get(url)).text(), 'GET:')
  assert.equal(tunnels, 0)
  assert.equal(await (await plugin('demo@second').http.post(url, { body: 'hello' })).text(), 'POST:hello')
  assert.equal(tunnels, 1)
  const consumer = plugin("demo")
  const oldClient = consumer.http
  dispose()
  service = null
  assert.equal(consumer.http, null)
  await assert.rejects(oldClient.get(url))
})
