import test from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 数据目录不可写时（DSH ACL 沙盒 / 只读 profile），插件仍应挂载并回退到自带人格，
// 不能把“人格播种失败”变成整个插件目录树加载失败。
test('persona 数据目录不可写时 seed/list 不抛错，当前人格有兜底文本', async () => {
  const home = mkdtempSync(join(tmpdir(), 'aurabot-persona-ro-'))
  const blocker = join(home, 'not-a-directory')
  writeFileSync(blocker, 'x')
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = blocker
  try {
    const { seedPersonas, listPersonas, currentPersonaText } = await import('../../src/persona/personas.ts')
    assert.doesNotThrow(() => seedPersonas())
    assert.deepEqual(listPersonas(), [])
    assert.equal(typeof currentPersonaText('default'), 'string')
    assert.ok(currentPersonaText('default').length > 0)
  } finally {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(home)
  }
})

test('角色卡只替换允许的时间字段并使用本地日期', async () => {
  const { renderPersonaText } = await import('../../src/persona/personas.ts')
  const body = '[[date]] [[time]] [[timezone]] [[process.env.SECRET]]'
  const instant = new Date(2026, 0, 1, 0, 2, 3)
  assert.equal(renderPersonaText('${date} ${time} ${weekday} ${timezone} ${process.env}', instant),
    '2026-01-01 00:02:03 星期四 ' + Intl.DateTimeFormat().resolvedOptions().timeZone + ' ${process.env}')
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  assert.equal(renderPersonaText(body, new Date(2026, 0, 1, 0, 2, 3)), '2026-01-01 00:02:03 ' + zone + ' [[process.env.SECRET]]')
})
