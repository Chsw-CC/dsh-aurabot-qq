import test from 'node:test'
import assert from 'node:assert/strict'
import { registerOutboundPolicyRoutes } from '../../packages/app/panel/agent/outbound-policy.ts'

test('从新页面保存推送策略保留原配置，包括已设置的根级档位', async () => {
  let config = {
    outboundPolicy: { tier: 'gate' },
    ext: { outboundPolicy: { tier: 'gate', sharedDailyMax: 3 } },
  }
  let handle
  registerOutboundPolicyRoutes({
    http: {
      route: (_, fn) => {
        handle = fn
      },
      readBody: async (req) => req.body,
    },
    getConfig: () => config,
    setConfig: (next) => {
      config = next
    },
    log: { info() {} },
  })
  assert.equal(
    (await handle({ method: 'POST', body: { tier: 'broker', activePolicy: 'purpose' } })).ok,
    true,
  )
  assert.deepEqual(config, {
    outboundPolicy: { tier: 'broker' },
    ext: { outboundPolicy: { tier: 'broker', activePolicy: 'purpose', sharedDailyMax: 3 } },
  })
})
