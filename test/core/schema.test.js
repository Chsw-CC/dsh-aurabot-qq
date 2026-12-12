import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  Schema,
  isSchema,
  schemaDefaults,
  schemaToField,
  schemaToSettings,
  validateSchema,
} from '../../src/core/config/shape/schema.ts'

const config = Schema.object({
  enabled: Schema.boolean().default(true).description('总开关'),
  source: Schema.union(['both', 'bilibili', 'netease']).default('both'),
  maxMinutes: Schema.natural().min(4).max(30).default(10),
  apiKey: Schema.string().role('secret').description('API Key'),
  legacy: Schema.string().default('').deprecated(),
  beta: Schema.boolean().default(false).experimental(),
})

test('同一进程重新加载 Schema 时复用已经扩展的构造器', async () => {
  const { Schema: reloaded } = await import('../../src/core/config/shape/schema.ts?second-load')
  assert.equal(reloaded, Schema)
  assert.equal(reloaded.path, Schema.path)
})

test('默认值从 Schema 派生', () => {
  assert.deepEqual(schemaDefaults(config), {
    enabled: true,
    source: 'both',
    maxMinutes: 10,
    apiKey: '',
    legacy: '',
    beta: false,
  })
})

test('面板字段：secret 走 password，union 走 select，标记位带过去', () => {
  const fields = Object.fromEntries(schemaToSettings(config).map((f) => [f.key, f]))
  assert.equal(fields.enabled.type, 'boolean')
  assert.equal(fields.apiKey.type, 'password')
  assert.equal(fields.source.type, 'select')
  assert.deepEqual(
    fields.source.options.map((o) => o.value),
    ['both', 'bilibili', 'netease'],
  )
  assert.equal(fields.maxMinutes.type, 'number')
  assert.equal(fields.maxMinutes.min, 4)
  assert.equal(fields.maxMinutes.max, 30)
  assert.equal(fields.legacy.deprecated, true)
  assert.equal(fields.beta.experimental, true)
  assert.equal(fields.enabled.label, '总开关')
})

test('校验：类型、范围、枚举、必填', () => {
  assert.equal(validateSchema(config, { maxMinutes: 5 }).ok, true)
  assert.equal(validateSchema(config, { maxMinutes: 3 }).ok, false)
  assert.equal(validateSchema(config, { maxMinutes: 99 }).ok, false)
  assert.equal(validateSchema(config, { maxMinutes: 6.5 }).ok, false, 'natural 要整数')
  assert.equal(validateSchema(config, { source: 'qq' }).ok, false)
  assert.equal(validateSchema(config, { source: 'netease' }).ok, true)
  assert.equal(validateSchema(config, { enabled: 'false' }).value.enabled, false)

  const needKey = Schema.object({ apiKey: Schema.string().required() })
  assert.equal(validateSchema(needKey, {}).ok, false)
  assert.match(validateSchema(needKey, {}).error, /apiKey/)
})

test('未填的字段回落默认值，已填的保留', () => {
  const r = validateSchema(config, { enabled: false, maxMinutes: 20 })
  assert.equal(r.ok, true)
  assert.equal(r.value.enabled, false)
  assert.equal(r.value.maxMinutes, 20)
  assert.equal(r.value.source, 'both')
  assert.equal(r.value.apiKey, '')
})

test('数组与嵌套对象', () => {
  const cfg = Schema.object({
    tags: Schema.array(Schema.string()).default([]),
    nested: Schema.object({ port: Schema.natural().max(65535).default(8080) }).default({}),
  })
  assert.deepEqual(schemaDefaults(cfg), { tags: [], nested: { port: 8080 } })
  const ok = validateSchema(cfg, { tags: ['a', 'b'], nested: { port: 9000 } })
  assert.equal(ok.ok, true)
  assert.equal(ok.value.nested.port, 9000)
  assert.equal(validateSchema(cfg, { tags: [1, {}] }).ok, false)
  assert.equal(validateSchema(cfg, { nested: { port: 70000 } }).ok, false)
})

test('isSchema 只认自家节点', () => {
  assert.equal(isSchema(config), true)
  assert.equal(isSchema({ type: 'object' }), false)
  assert.equal(isSchema(null), false)
})

test('表格字段描述元素类型，复合密码组不暴露默认凭据', () => {
  const area = schemaToField(Schema.string().role('textarea', { rows: [2, 4] }), 'prompt')
  assert.deepEqual(area.rows, [2, 4])
  assert.equal(area.type, 'textarea')
  assert.equal(schemaToField(Schema.array(Schema.object({})).role('table'), 'rules').role, 'table')
  const table = Schema.array(
    Schema.object({
      platform: Schema.union(['qq', 'sandbox']),
      age: Schema.natural().min(1).max(5),
    }),
  ).default([])
  const hidden = Schema.object({
    token: Schema.string().role('secret').default('fixture-credential'),
  })
  const [targets, access] = schemaToSettings(Schema.object({ targets: table, access: hidden }))
  assert.equal(targets.type, 'array')
  assert.equal(targets.item.type, 'object')
  assert.deepEqual(
    targets.item.fields.map((f) => f.type),
    ['select', 'number'],
  )
  assert.equal(targets.item.fields[1].step, 1)
  assert.equal(access.type, 'password')
  assert(!JSON.stringify(access).includes('fixture-credential'))
  assert.equal(validateSchema(table, [{ platform: 'sandbox', age: 6 }]).ok, false)
})

test('必填字段未填写不会推导出有效配置', () => {
  const schema = Schema.object({ flag: Boolean, count: Number, text: Schema.string().required() })
  assert.deepEqual(schemaDefaults(schema), {})
  assert.equal(validateSchema(schema, schemaDefaults(schema)).ok, false)
  assert.equal(validateSchema(schema, { flag: false, count: 0, text: '已填写' }).ok, true)
  assert.equal(validateSchema(schema, { flag: false, count: ' ', text: '已填写' }).ok, false)
  assert.equal(validateSchema(schema, { flag: false, count: 0, text: '  ' }).ok, false)
})
