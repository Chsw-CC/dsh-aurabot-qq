import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSuperAgent } from '../../packages/modules/memory/super-agent.ts'

test('group replies follow the confirmed bot account and persona under each sharing mode', () => {
  const platform = 'sandbox', botId = 'sandbox-bot', selfId = 'account-1', persona = 'fish'
  const cfg = {
    owners: [{ platform, botId, userId: 'admin' }],
    group: { ownerBrief: { enabled: true, groups: [] } },
    inboundAccess: { groups: [{ platform, botId, id: 'A' }], privateUsers: [], blockedUsers: [] },
  }
  let clock = Date.now()
  const agent = createSuperAgent(() => ':memory:', () => cfg, () => clock)
  const sent = { platform, botId, bot: { selfId }, target: { type: 'group', id: 'A' },
    elements: [{ type: 'text', attrs: { content: '活动改到下午三点' } }], messageId: 'receipt' }
  const hint = (room = 'private:admin', account = selfId, actor = persona) =>
    agent.recall(room + '#sandbox/sandbox-bot', account, actor, '那我几点到')
  try {
    agent.remember({ ...sent, messageId: '' }, persona)
    agent.remember({ ...sent, target: { type: 'group', id: 'B' } }, persona)
    assert.equal(hint(), '')
    agent.remember(sent, persona)
    agent.remember(sent, persona)
    assert.equal(hint().match(/下午三点/g).length, 1)
    for (const key of ['group:A', 'group:B', 'private:guest']) assert.equal(hint(key), '')
    cfg.inboundAccess.groups.push({ platform, botId, id: 'B' })
    assert.match(hint('group:B'), /下午三点/)
    assert.equal(hint('private:guest'), '')
    cfg.memory = { sharing: 'owner' }
    assert.equal(hint('group:B'), '')
    assert.match(hint(), /下午三点/)
    cfg.memory.sharing = 'off'
    assert.equal(hint(), '')
    assert.equal(hint('group:B'), '')
    cfg.memory.sharing = 'groups'
    assert.equal(hint(undefined, 'account-2'), '')
    assert.equal(hint(undefined, selfId, 'other'), '')
    cfg.group.ownerBrief.groups = ['B']
    assert.equal(hint(), '')
    cfg.group.ownerBrief.groups = []
    cfg.inboundAccess.blacklistEnabled = true
    cfg.inboundAccess.blockedGroups = [{ platform, botId, id: 'A' }]
    assert.equal(hint(), '')
    cfg.inboundAccess.blockedGroups = []
    agent.invalidate({ platform, botId, selfId, channelId: 'A', messageId: sent.messageId })
    assert.equal(hint(), '')
    agent.remember(sent, persona)
    clock += 86400000
    assert.equal(hint(), '')
  } finally { agent.close() }
})
