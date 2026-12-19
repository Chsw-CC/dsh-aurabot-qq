import test from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('persona 数据目录不可写时 seed/list 不抛错，当前人格有兜底文本', async () => {
  const home = mkdtempSync(join(tmpdir(), 'aurabot-persona-ro-'))
  const blocker = join(home, 'not-a-directory')
  writeFileSync(blocker, 'x')
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = blocker
  try {
    const { seedPersonas, listPersonas, currentPersonaText } = await import(
      '../../src/persona/personas.ts'
    )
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

test('角色卡的时间变量保持稳定，仅指向本轮时钟', async () => {
  const { renderPersonaText } = await import('../../src/persona/personas.ts')
  const body = '[[date]] [[time]] [[timezone]] [[process.env.SECRET]]'
  const text = renderPersonaText(body)
  assert.equal(text, '（见本轮【当前本机时间】中的日期） （见本轮【当前本机时间】中的时刻） （见本轮【当前本机时间】中的时区） [[process.env.SECRET]]')
  assert.equal(renderPersonaText('${weekday} ${time}'), '（见本轮【当前本机时间】中的星期） （见本轮【当前本机时间】中的时刻）')
})
