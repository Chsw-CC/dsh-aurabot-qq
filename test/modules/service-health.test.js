import test from 'node:test'
import assert from 'node:assert/strict'
import { serviceHealth } from '../../src/core/module/kernel/service-health.ts'

test('服务实际执行成功才就绪，重载和改配置使结果失效', async () => {
  let finish
  const rec = { exports: { testService: () => new Promise(resolve => { finish = resolve }) } }
  const live = new Map([['voice', rec]])
  const config = { voice: { backend: 'first' } }
  const probes = serviceHealth(live, () => config)
  assert.equal(probes.state('voice'), 'untested')
  const pending = probes.test('voice')
  assert.equal(probes.state('voice'), 'testing')
  assert.equal((await probes.test('voice')).ok, false)
  finish()
  assert.equal((await pending).ok, true)
  assert.equal(probes.state('voice'), 'ready')
  config.voice.backend = 'next'
  assert.equal(probes.state('voice'), 'untested')
  rec.exports.testService = async () => { throw Error('服务离线') }
  assert.equal((await probes.test('voice')).ok, false)
  assert.equal(probes.state('voice'), 'failed')
  live.delete('voice')
  assert.equal(probes.state('voice'), 'untested')
})

test('服务显式报告未就绪时保持黄灯', async () => {
  const rec = { def: { kind: 'service' }, exports: { serviceReady: () => true, testService: () => ({ ok: false, message: '未配置' }) } }
  const health = serviceHealth(new Map([['svc', rec]]), () => ({}))
  assert.deepEqual(await health.test('svc'), { ok: false, message: '未配置' })
  assert.equal(health.state('svc'), 'failed')
})
