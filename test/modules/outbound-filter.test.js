import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModuleEvents } from '../../src/core/module/kernel/events.ts'
import { createSendEvents } from '../../src/core/bot/send-events.ts'
import { normalize } from '../../src/core/config/state/normalize.ts'
import { config } from '../../packages/modules/outbound-filter/config.ts'
import { apply } from '../../packages/modules/outbound-filter/filter.ts'
import { schemaDefaults } from '../../src/core/config/shape/schema.ts'

test('出站正文、链接和附件名在实际投递前过滤，修改规则后立即生效', async () => {
  const settings = schemaDefaults(config)
  const warnings = []
  const events = createModuleEvents((owner, event, error) => {
    throw error
  })
  events.subscribe('observer', 'before-send', () => true)
  apply({
    config: settings,
    logger: { warn: (warning) => warnings.push(warning) },
    on: (name, fn) => events.subscribe('filter', name, fn),
  })
  const sent = []
  const deliver = createSendEvents(events.claim, (name) => sent.push(name))
  const send = (...elements) =>
    deliver({ id: 'one', platform: 'test' }, 'private', 'recipient', elements, async () => {
      sent.push('transport')
      return 'receipt'
    })
  const text = (content) => ({ type: 'text', attrs: { content } })
  const blocked = async (...elements) => {
    const old = sent.length
    assert.deepEqual(await send(...elements), { ok: false, cancelled: true })
    assert.equal(sent.length, old)
  }
  const secret = 'fixture-example-12345'
  await blocked(text('配置在C:\\\\Users\\\\tester\\\\settings.json'))
  await blocked(text('文件位于/home/tester/private'))
  await blocked(text('测试【sk-apikey】'))
  for (const value of [
    'SK-APIKEY',
    'AB-token1234',
    'KG_12345678',
    'API key: test12345',
    '192.168.3.3',
    '172.31.5.12',
    'http://[fd12::17]:8800/',
    '/workspace/project/config.json',
    Buffer.from('/tmp/a').toString('base64'),
    Buffer.from('D:\\音乐\\参考.mp3').toString('base64url'),
  ])
    await blocked(text(value))
  await blocked(text('sk-1234567890abcdef'))
  await blocked({ type: 'file', attrs: { name: 'sk-apikey.txt' } })
  await blocked(text('-----BEGIN '), {
    type: 'strong',
    attrs: {},
    children: [text('PRIVATE KEY-----')],
  })
  await blocked({
    type: 'image',
    attrs: { src: 'file:///private/photo.jpg', title: 'api_key=' + secret },
  })
  await blocked({
    type: 'image',
    attrs: { src: 'https://example.org/photo?access_token=' + secret },
  })
  await blocked({ type: 'a', attrs: { href: 'https://example.org/?api_key=' + secret } })
  assert.equal(await send(text('公开网页 https://example.org/home/docs')), 'receipt')
  assert.equal(
    await send({ type: 'image', attrs: { src: 'file:///private/photo.jpg', name: 'photo.jpg' } }),
    'receipt',
  )
  assert.deepEqual(sent, ['transport', 'send', 'transport', 'send'])
  assert.equal(await send(text('仅讨论 sk- 前缀和 apiKey 字段')), 'receipt')
  settings.patterns = ['[']
  await blocked(text('等待修正规则'))
  await blocked(text('仍在等待'))
  assert.equal(warnings.filter((line) => line.includes('格式无效')).length, 1)
  settings.patterns = ['EXAMPLE']
  await blocked(text('example'))
  assert.equal(await send(text('可以发送')), 'receipt')
  assert.ok(warnings.every((line) => !line.includes(secret)))
})

test('原样保存的旧默认规则升级，自定义和空规则保留', () => {
  const legacy = [
    String.raw`\b[A-Z]:[\\/][^\s<>|]+|file:\/\/|\\\\[\w.-]+\\[^\s<>|]+`,
    String.raw`(?<![a-z0-9./_-])\/(?:Users|home|root|etc|var|tmp|opt|mnt|srv|private|Volumes|usr|run)\/[^\s<>]+`,
    String.raw`\b(?:sk-[\w-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b`,
    String.raw`\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|authorization)\s*["']?\s*[:=]\s*["']?(?:bearer\s+)?[\w./+=-]{8,}`,
    String.raw`-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----`,
  ]
  const rules = (patterns) =>
    normalize({ ext: { 'outbound-filter': { patterns } } }).ext['outbound-filter'].patterns
  assert.equal(rules(legacy), undefined)
  assert.deepEqual(rules([...legacy, '自定义']), [...legacy, '自定义'])
  assert.deepEqual(rules([]), [])
})
