import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerTargets } from '../../packages/modules/purpose/owners.ts'

const owner = { platform: 'telegram', botId: 'tg', userId: '42' }
const bot = { platform: 'telegram', id: 'tg', selfId: '100', status: 'online' }
const targets = (account) =>
  ownerTargets({ root: { config: { owners: [owner] } }, bots: { list: () => [account] } })

test('主动搭话忽略断开或尚未取得身份的账号', () => {
  assert.deepEqual(targets({ ...bot, status: 'offline' }), [])
  assert.deepEqual(targets({ ...bot, selfId: '' }), [])
})
test('主动搭话识别在线非 QQ 适配器的主人', () => {
  assert.deepEqual(targets(bot), [{ platform: 'telegram', botId: 'tg', type: 'private', id: '42' }])
  assert.deepEqual(targets({ ...bot, id: 'other' }), [])
})
