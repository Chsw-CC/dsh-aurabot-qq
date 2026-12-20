import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { createModelAlerts } from '../../packages/modules/chat/turn/model-alerts.ts'

test('错误按群和类型限频，只通知对应主人，不包含上游响应', async () => {
  const cfg = normalize({ enabled: true, owners: [
    { platform: 'qq', botId: 'a', userId: '12345', role: 5 },
    { platform: 'qq', botId: 'a', userId: '23456', role: 4 },
  ] })
  const sent = []
  let time = 0
  const notify = createModelAlerts({ getConfig: () => cfg, now: () => time,
    sendText: async (id, msg) => sent.push([id, msg]), log: console })
  const fail = (code, id = 'group:12#qq/a') => notify(id, { kind: 'failed', error: { message: 'HTTP ' + code + ' secret' } })
  await fail(429)
  assert.equal(sent.length, 0)
  assert.equal(cfg.modelAlerts.minutes, 60)
  cfg.modelAlerts.enabled = true
  await Promise.all([fail(429), fail(429), fail(502), fail(503), fail(504)])
  await fail(429, 'private:12#qq/a')
  await fail(429, 'group:12#qq/b')
  time += 3599999
  await fail(429)
  assert.equal(sent.length, 4)
  time++
  await fail(429)
  assert.equal(sent.length, 5)
  assert.ok(sent.every(([id, msg]) => id === 'private:12345#qq/a' && msg.includes('12') && !msg.includes('secret')))
})
