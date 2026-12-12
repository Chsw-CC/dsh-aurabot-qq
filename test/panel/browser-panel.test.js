import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readClientSource } from '../helpers/client-source.js'

const client = readClientSource()
const plugin = (file) =>
  readFileSync(new URL('../../packages/modules/browser/web/' + file, import.meta.url), 'utf8')
const page = plugin('Panel.tsx')
const config = ['shape/defaults.ts', 'state/normalize.ts']
  .map((f) => readFileSync(new URL('../../src/core/config/' + f, import.meta.url), 'utf8'))
  .join('\n')

test('浏览器页接上了页签、导航、组件、路由和脏检查', () => {
  assert.ok(client.includes("{ id: 'browser', label: '浏览器' }"), '缺浏览器页签')
  assert.ok(client.includes("tabs: ['browser', 'ext:ffmpeg'"), '浏览器页要注册在服务插件中')
  assert.ok(
    client.includes('...browserPages') && plugin('client.ts').includes('browser: BrowserPanel'),
    '组件表缺 browser → Browser',
  )
  assert.ok(page.includes('function BrowserPanel('), '缺 Browser 组件')
  assert.ok(client.includes("browser: '浏览器 侧边"), '搜索索引缺浏览器关键词')
  assert.ok(client.includes("browser: ['browser']"), '浏览器页的未保存改动没接上')
})

test('全局开关落在 browser 段：默认关 + 归一化补默认值', () => {
  assert.match(
    config,
    /browser:\s*\{\s*useDshSidebar:\s*false\b/,
    'DEFAULTS 缺 browser.useDshSidebar: false',
  )
  assert.ok(
    config.includes('c.browser.useDshSidebar = bool(c.browser.useDshSidebar, false)'),
    '缺 browser.useDshSidebar 归一化',
  )
  assert.ok(
    config.includes('if (!isObj(c.browser)) c.browser = structuredClone(DEFAULTS.browser)'),
    '老配置缺 browser 段兜底',
  )
})

test('浏览器页展示本机浏览器路径，侧边浏览器开关标注不推荐', () => {
  assert.ok(page.includes('draft.browser.useDshSidebar'), '面板没读 browser.useDshSidebar')
  assert.ok(page.includes('update({ useDshSidebar })'), '面板没写 browser.useDshSidebar')
  assert.ok(
    page.includes('浏览器配置引导') &&
      page.includes('下载 Chrome') &&
      page.includes('重新查找可执行文件'),
    '缺配置引导操作',
  )
  assert.ok(page.includes('DSH 侧边浏览器'), '缺「DSH 侧边浏览器」说明文案')
  assert.ok(page.includes('不推荐'), '侧边浏览器要标注不推荐')
  assert.ok(page.includes("get('/panel/browser'"), '要展示本机找到的浏览器路径')
})
