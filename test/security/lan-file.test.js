import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { test } from 'node:test'
import { fetchImage, setLanFileDirectory, setSsrpMode } from '../../src/core/net/index.ts'
import { lanFileDirectory } from '../../src/core/net/lan-file.ts'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5S8AAAAASUVORK5CYII=',
  'base64',
)
const wav = Buffer.from('RIFF0000WAVEfmt ')

test('只有指定的内网目录可以发起文件下载，响应头与文件头均需匹配', async (t) => {
  const base = 'http://192.168.1.20:8090/media/'
  setLanFileDirectory(() => base)
  setSsrpMode(() => 'loose')
  t.after(() => {
    setLanFileDirectory(() => '')
    setSsrpMode(() => 'strict')
  })
  let requests = 0
  const file = (url, type = 'image/png', bytes = png, options = {}) =>
    fetchImage(url, {
      ...options,
      fetchImpl: async (_, init) => {
        requests++
        assert.equal(init.redirect, 'error')
        return new Response(bytes, { headers: { 'content-type': type } })
      },
    })
  assert.deepEqual(await file(base + '图.png'), png)
  assert.deepEqual(await file(base + 'voices/take.wav', 'application/octet-stream', wav), wav)
  await assert.rejects(file(base + 'item', 'application/json'), /文件类型/)
  await assert.rejects(file(base + 'item', 'text/html'), /文件类型/)
  await assert.rejects(file(base + 'item', 'image/png', 'a response containing text'), /文件类型/)
  await assert.rejects(file(base + 'item', 'audio/wav', png), /文件类型/)
  await assert.rejects(file(base + 'item', 'image/png', png, { maxBytes: 16 }), /上限/)
  const before = requests
  for (const url of [
    base + '../status',
    base + '%2e%2e%2fstatus',
    base + 'x?op=1',
    base.replace('8090', '8091') + 'x',
  ]) {
    await assert.rejects(file(url), /内网/)
  }
  setSsrpMode(() => 'strict')
  await assert.rejects(file(base + '图.png'), /内网/)
  assert.equal(requests, before)
  for (const base of [
    'http://127.0.0.1/media/',
    'http://169.254.169.254/media/',
    'http://192.168.1.20/',
  ]) {
    assert.equal(lanFileDirectory(base), undefined)
  }
})

test('通过本机测试文件服务下载图片，拒绝网页和重定向', async (t) => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .find(
      (n) => n?.family === 'IPv4' && !n.internal && lanFileDirectory(`http://${n.address}/media/`),
    )
  if (!lan) return t.skip('没有可用的内网接口')
  const server = createServer((req, res) => {
    if (req.url === '/media/image') res.writeHead(200, { 'Content-Type': 'image/png' }).end(png)
    else if (req.url === '/media/redirect') res.writeHead(302, { location: '/media/image' }).end()
    else res.writeHead(200, { 'Content-Type': 'text/html' }).end('test page')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, lan.address, resolve)
  })
  const base = `http://${lan.address}:${server.address().port}/media/`
  t.after(async () => {
    setLanFileDirectory(() => '')
    setSsrpMode(() => 'strict')
    await new Promise((resolve) => server.close(resolve))
  })
  setLanFileDirectory(() => base)
  setSsrpMode(() => 'loose')
  assert.deepEqual(await fetchImage(base + 'image'), png)
  await assert.rejects(fetchImage(base + 'page'), /文件类型/)
  await assert.rejects(fetchImage(base + 'redirect'))
  setSsrpMode(() => 'strict')
  await assert.rejects(fetchImage(base + 'image'), /内网/)
})
