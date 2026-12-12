import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { acceptsInbound } from '../../src/chat/inbound/filter/global-access.ts'

const rule = (scope = 'groups', groups = ['g']) => ({
  enabled: true,
  rules: [{ userId: 'guest', scope, groups }],
})
function policies(memberFilter) {
  return normalize({
    inboundAccess: { allBots: [{ platform: 'test', botId: 'bot' }] },
    memberFilter,
  })
}
function allows(config, type, channelId = 'g', userId = 'guest') {
  return acceptsInbound(
    config.inboundAccess,
    { platform: 'test', id: 'bot' },
    { type, channelId, userId },
  )
}

test('已有群规则进入可见黑名单，保留原来的频道范围和私聊', () => {
  const config = policies(rule())
  assert.ok(!Object.hasOwn(config, 'memberFilter'))
  assert.deepEqual(config.inboundAccess.blockedUsers, [
    { platform: '*', id: 'guest', channels: ['g'] },
  ])
  assert.equal(allows(config, 'group'), false)
  assert.equal(allows(config, 'channel'), false)
  assert.equal(allows(config, 'group', 'other'), true)
  assert.equal(allows(config, 'group', 'g', 'someone'), true)
  assert.equal(allows(config, 'private'), true)
  assert.deepEqual(normalize(config).inboundAccess.blockedUsers, config.inboundAccess.blockedUsers)
  config.inboundAccess.blockedUsers = []
  assert.equal(allows(normalize(config), 'group'), true)
})

test('所有群范围不影响私聊，停用、空范围和无效规则不会启用黑名单', () => {
  const all = policies(rule('all', []))
  assert.equal(allows(all, 'group', 'other'), false)
  assert.equal(allows(all, 'private'), true)
  for (const value of [
    undefined,
    { ...rule(), enabled: false },
    rule('groups', []),
    rule('bad', []),
    rule('groups', ['invalid/../id']),
  ]) {
    const config = policies(value)
    assert.deepEqual(config.inboundAccess.blockedUsers, [])
    assert.equal(config.inboundAccess.blacklistEnabled, false)
    assert.equal(allows(config, 'group'), true)
  }
})
