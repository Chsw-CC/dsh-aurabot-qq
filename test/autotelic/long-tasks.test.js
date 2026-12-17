import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalize } from '../../src/core/config/index.ts'
import { presetFor } from '../../src/chat/policy/rules/access.ts'
import { rulesText } from '../../src/persona/personas.ts'
import { createDangerGuard } from '../../src/security/danger.ts'

test('新安装默认打开长任务模式，老用户存过的不变', () => {
  assert.equal(normalize({}).longTasks, true)
  assert.equal(normalize({ longTasks: false }).longTasks, false)
  assert.equal(presetFor('full', normalize({})), 'aurabot-private-long')
  assert.equal(presetFor('social', normalize({})), 'aurabot-social')
})

test('规则跟着开关走，只进主人私聊', () => {
  const rules = rulesText('private', normalize({ ownerName: '主人' }))
  assert.match(rules, /放到后台/)
  assert.match(rules, /<message>.*优先用 subagent.*不重复派活/)
  assert.match(rules, /接单成功.*结束本轮.*核对产物/)
  assert.doesNotMatch(rulesText('private', normalize({ longTasks: false })), /优先用 subagent/)
  assert.doesNotMatch(rulesText('private', normalize({ longTasks: false })), /放到后台/)
  assert.doesNotMatch(rulesText('social', normalize({})), /放到后台/)
})

test('预设里不挂团队工具：DSH 的开关已经全局挂了，重复注册会让会话建不起来', () => {
  const yml = readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(yml, /^\s*(- id:|name:).*agent-team/m)
  assert.match(rulesText('private', normalize({})), /subagent.*subagent_fork/)
  assert.doesNotMatch(rulesText('private', normalize({})), /spawn_teammate/)
  assert.doesNotMatch(rulesText('social', normalize({})), /subagent|spawn_teammate/)
})

test('spawn_teammate 只有主人私聊能用', async () => {
  const guard = createDangerGuard({
    getConfig: () => ({ owners: [{ platform: 'qq', userId: '1' }] }),
    chatOfSession: (id) =>
      ({
        own: 'private:1#qq/adapter-onebot',
        group: 'group:9#qq/adapter-onebot',
        other: 'private:2#qq/adapter-onebot',
        sys: 'system:diary',
      })[id] || '',
  })
  const run = (id, name = 'spawn_teammate') =>
    guard.preExecute({ name, agent: { session: { id } } }, async () => ({ kind: 'allow' }))
  for (const tool of ['subagent', 'subagent_fork', 'spawn_teammate', 'spawn_agent']) {
    assert.equal((await run('own', tool)).kind, 'allow')
    for (const id of ['group', 'other', 'sys']) assert.equal((await run(id, tool)).kind, 'deny', tool)
  }
  assert.equal((await run('dsh-normal')).kind, 'allow', 'DSH 自己的会话不管')
  assert.equal((await run('group', 'send_message')).kind, 'allow')
})
