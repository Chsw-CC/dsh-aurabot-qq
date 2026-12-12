import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stripVTControlCharacters } from 'node:util'
import { changedInputs, colorReloadLine, reloadLine } from '../../src/core/support/log/dev-reload.ts'

test('开发终端用本地时间，红色仅标记 hmr 和路径，日志文件保留纯文本', () => {
  const now = new Date(2026, 0, 2, 3, 4, 5)
  const line = reloadLine('前端重新打包', 'client\\页面 样式.css', { now })
  assert.equal(line, '2026-01-02 03:04:05 [I] hmr 前端重新打包  client/页面 样式.css')
  const output = colorReloadLine(line)
  assert.ok(output.includes('\x1b[91mhmr\x1b[0m'))
  assert.ok(output.endsWith('\x1b[91mclient/页面 样式.css\x1b[0m'))
  assert.equal(stripVTControlCharacters(output), line)
  assert.equal(colorReloadLine('[dev] 其他输出'), '[dev] 其他输出')
  assert.match(reloadLine('插件热重载失败', 'bad\nname.ts', { failed: true }), /\[E\].*bad\?name.ts$/)
})

test('一批变更列出新增、修改和删除的文件，忽略未变文件', () => {
  const old = new Map(Object.entries({ a: '1', b: '2', c: '3' }))
  const next = new Map(Object.entries({ a: '1', b: '4', d: '5' }))
  assert.deepEqual(changedInputs(old, next), ['b', 'c', 'd'])
})
