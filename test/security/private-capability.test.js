import { test } from 'node:test'
import assert from 'node:assert/strict'
import { privateCapabilityAllowed } from '../../src/chat/policy/rules/access.ts'
import { normalize } from '../../src/core/config/index.ts'

test('功能授权要求私聊白名单和对应功能名单同时匹配', () => {
  const chat = { kind: 'private', platform: 'qq', botId: 'first', userId: '12345' }
  const cfg = normalize({
    inboundAccess: {
      privateUsers: [{ platform: chat.platform, botId: chat.botId, id: chat.userId }],
    },
    capabilityAllow: { image: ['12345', '99999'], song: ['12345'] },
  })
  assert.equal(privateCapabilityAllowed(cfg, chat, 'image'), true)
  assert.equal(privateCapabilityAllowed(cfg, chat, 'song'), true)
  assert.equal(privateCapabilityAllowed(cfg, chat, 'video'), false)
  assert.equal(privateCapabilityAllowed(cfg, { ...chat, userId: '99999' }, 'image'), false)
  assert.equal(privateCapabilityAllowed(cfg, { ...chat, kind: 'group' }, 'image'), false)
  assert.equal(privateCapabilityAllowed(cfg, { ...chat, platform: 'telegram' }, 'image'), false)
  assert.equal(privateCapabilityAllowed(cfg, { ...chat, botId: 'second' }, 'image'), false)
  assert.equal(
    privateCapabilityAllowed(cfg, { kind: 'private', userId: chat.userId }, 'image'),
    false,
  )
})
