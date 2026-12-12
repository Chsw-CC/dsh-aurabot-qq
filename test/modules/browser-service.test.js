import { createPluginScope } from '../../src/core/module/context/scope.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../packages/modules/browser/index.ts'
import { browserStatus } from '../../src/core/runtime/browser.ts'

test('配置无效的浏览器路径时显示错误并保留自动发现的候选', () => {
  const status = browserStatus(false, 'not-a-browser')
  assert.equal(status.found, false)
  assert.equal(status.path, '')
  assert.match(status.message, /自定义路径/)
})

test('本机浏览器服务使用原生页面，回收闲置页并保留活动页', async (t) => {
  if (!browserStatus().found) {
    t.skip('本机没有安装 Chromium')
    return
  }
  const services = new Map()
  let sweep, dispose
  const config = { browser: { idleMinutes: 10, executablePath: '' } }
  const lifetime = new AbortController()
  apply({
    scope: createPluginScope(lifetime.signal),
    root: { config },
    provide: (name, value) => services.set(name, value),
    on: (event, fn) => {
      dispose = () => {
        lifetime.abort()
        return fn()
      }
    },
    setInterval: (fn, _ms) => {
      sweep = fn
    },
  })
  t.after(() => dispose())
  const service = services.get('puppeteer')
  const browser = await service.launch({ headless: true })
  const idle = await browser.newPage(),
    active = await browser.newPage()
  await Promise.all([
    idle.goto('data:text/html,<title>Idle</title>'),
    active.goto('data:text/html,<title>Active</title>'),
  ])
  assert.equal(await active.title(), 'Active')
  const start = Date.now()
  let time = start
  t.mock.method(Date, 'now', () => time)
  time += 9 * 60000
  await sweep()
  assert.equal(idle.isClosed(), false)
  time += 2 * 60000
  service.touch(active)
  await sweep()
  assert.equal(idle.isClosed(), true)
  assert.equal(active.isClosed(), false)
  await dispose()
  assert.equal(browser.connected, false)
})
