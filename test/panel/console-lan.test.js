import test from 'node:test'
import assert from 'node:assert/strict'
import { createHttp } from '../../packages/app/http.ts'

test('内网管理入口要求网卡地址、宿主认证和拥有者身份', () => {
  let admission
  const ctx = { effect() {}, get: () => ({ admit: () => admission }) }
  const host = '10.1.2.3'
  const http = createHttp({
    ctx,
    prefix: '/aurabot/api',
    getConfig: () => ({ consoleNetwork: { host: '0.0.0.0' } }),
    log: { warn() {} },
    getMods: () => null,
  })
  const req = {
    url: '/aurabot/api/panel/config',
    headers: { host: host + ':8787' },
    socket: { remoteAddress: '10.1.2.8', localAddress: host },
  }
  assert.equal(http.panelBlocked(req, {}), true)
  admission = { peer: { principal: { kind: 'owner' } } }
  assert.equal(http.panelBlocked(req, {}), false)
  assert.equal(http.adminHostBlocked(req, {}), false)
  req.headers.host = 'other.example:8787'
  assert.equal(http.panelBlocked(req, {}), true)
  req.headers.host = host + ':8787'
  admission = { peer: { principal: { kind: 'guest' } } }
  assert.equal(http.panelBlocked(req, {}), true)
})
