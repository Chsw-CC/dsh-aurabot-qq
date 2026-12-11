import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  Schema,
  resolveComputed,
  schemaDefaults,
  schemaToField,
  schemaToSettings,
  validateSchema,
  validPickerPath,
} from '../../src/core/config/shape/schema.ts'
import { DynamicSchemas } from '../../src/core/module/context/dynamic-schema.ts'
import { registerSchemaFiles } from '../../packages/app/panel/system/schema-files.ts'
import { dataDir } from '../../src/core/store/index.ts'

test('路径限定、嵌套项、日期、位集和构造函数简写', () => {
  const s = Schema.object({
    path: Schema.path({ filters: ['.wav'], allowCreate: true }).required(),
    slots: Schema.dict(Schema.tuple([String, Number])),
    at: Schema.date(),
    mask: Schema.bitset({ read: 1, write: 2 }).default(1).disabled(),
  })
  for (const path of [
    '../secret.wav',
    'data/files/../secret.wav',
    'data/files/NUL.wav',
    'data/files/c:x.wav',
    'data/files/a\\b.wav',
    'data/files/a.mp3',
    '',
  ])
    assert.equal(validateSchema(s, { path }).ok, false, path)
  for (const path of ['D:\\音频\\sample.wav', '/Users/demo/sample.wav', '/tmp/参考.wav'])
    assert.ok(validateSchema(s, { path }).ok, path)
  assert.equal(validateSchema(s, { path: '/tmp/sample.mp3' }).ok, false)
  const r = validateSchema(s, {
    path: 'data/files/样本.WAV',
    slots: { a: ['点', 4] },
    mask: ['read', 'write'],
    at: '2026-10-12T09:00:00Z',
  })
  assert.ok(r.ok, r.error)
  assert.equal(r.value.mask, 3)
  assert.ok(r.value.at instanceof Date)
  assert.equal(validateSchema(s, { path: 'data/files/a.wav', slots: { bad: ['点'] } }).ok, false)
  assert.equal(schemaToSettings(s)[3].disabled, true)
  assert.equal(validPickerPath('data/files/demo/file.wav'), true)
  assert.equal(validateSchema(Schema.path({ filters: ['directory'] }), 'data/files').ok, true)
  assert.equal(validateSchema(Schema.path(), 'data/files').ok, false)
  assert.equal(validateSchema(s, { path: 'data/files' }).ok, false)
})

test('草稿允许嵌套必填值留空，保留其他字段的校验及未完成的转换输入', () => {
  const schema = Schema.object({
    entries: Schema.array(
      Schema.object({
        transcript: Schema.string().required(),
        count: Schema.number().min(0).required(),
        code: Schema.transform(Schema.string().required(), (s) => s.toUpperCase()),
      }),
    ),
  })
  const raw = { entries: [{ transcript: '  ', count: '', code: '' }] }
  assert.deepEqual(validateSchema(schema, raw, undefined, 'draft').value, raw)
  assert.equal(validateSchema(schema, raw).ok, false)
  raw.entries[0].count = -1
  assert.match(validateSchema(schema, raw, undefined, 'draft').error, /count/)
  Object.assign(raw.entries[0], { transcript: '原话', count: 0, code: 'ok' })
  assert.deepEqual(validateSchema(schema, raw, undefined, 'draft'), validateSchema(schema, raw))
})

test('条件分组、联合类型、旧配置转换、按会话求值', () => {
  const config = Schema.intersect([
    Schema.object({ type: Schema.union(['a', 'b']).default('a') }).description('基础'),
    Schema.union([
      Schema.object({ type: Schema.const('a').required(), n: Schema.number().default(4) }),
      Schema.object({
        type: Schema.const('b').required(),
        words: Schema.union([Schema.array(String), Schema.transform(String, (s) => [s])]),
      }),
    ]),
  ])
  assert.deepEqual(schemaDefaults(config), { type: 'a', n: 4 })
  assert.deepEqual(validateSchema(config, { type: 'b', words: '你好' }).value, {
    type: 'b',
    words: ['你好'],
  })
  assert.deepEqual(schemaToSettings(config).find((f) => f.key === 'words').when, { type: 'b' })
  assert.deepEqual(validateSchema(Schema.union([Number, String]), '10').value, '10')
  const rule = {
    $switch: { branches: [{ case: { $eq: [{ $: 'platform' }, 'qq'] }, then: 5 }], default: 2 },
  }
  const s = Schema.computed(Number)
  assert.deepEqual(validateSchema(s, rule).value, rule)
  assert.equal(resolveComputed(rule, { platform: 'qq' }), 5)
  assert.equal(resolveComputed(rule, { platform: 'sandbox' }), 2)
})

test('真实文件选择器按字段和实例处理上传、目录、过滤与同名文件', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'aura-schema-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(async () => {
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    await rm(root, { recursive: true, force: true })
  })
  const id = 'schema-file-test'

  const fields = schemaToSettings(
    Schema.object({
      audio: Schema.path({ filters: ['.wav', 'directory'], allowCreate: true }),
      read: Schema.path(),
    }),
  )
  let run
  registerSchemaFiles(
    {
      route: (_path, fn) => {
        run = fn
      },
      query: (req) => req.query,
    },
    { status: () => [{ id, settings: fields, instances: [{ id: 'second' }] }] },
    () => ({ files: { maxMB: 1 } }),
  )
  const request = (method, extras = {}, body = Buffer.from('audio')) =>
    run({
      method,
      query: { id, field: '["audio"]', instance: 'second', ...extras },
      async *[Symbol.asyncIterator]() {
        yield body
      },
    })
  await assert.rejects(
    request('POST', { action: 'upload', name: 'oversize.wav' }, Buffer.alloc(1048577)),
    /上限/,
  )
  await request('POST', { action: 'mkdir', name: 'samples' })
  const upload = () => request('POST', { dir: 'samples', action: 'upload', name: 'hello.wav' })
  const [a, b] = await Promise.all([upload(), upload()])
  assert.notEqual(a.path, b.path)
  assert.equal((await request('GET', { dir: 'samples' })).entries.length, 2)
  assert.equal(
    (
      await readFile(join(dataDir('modules-data', id, 'instances', 'second'), a.path.slice(5)))
    ).toString(),
    'audio',
  )
  assert.deepEqual((await request('GET', { instance: '' })).entries, [])
  await assert.rejects(request('POST', { action: 'upload', name: 'x.exe' }))
  await assert.rejects(request('POST', { action: 'upload', name: 'x.wav', field: '["read"]' }))
  await assert.rejects(request('GET', { dir: '..' }))
})

test('删除字典键、重命名与切换分支后不会继承旧键', async () => {
  const { mergePluginSettings, instanceSettings, restorePluginSettings } = await import(
    '../../src/core/config/plugin-settings.ts'
  )
  const fields = schemaToSettings(
    Schema.object({
      nested: Schema.object({ names: Schema.dict(String) }),
      mode: Schema.union([Schema.object({ first: String }), Schema.object({ second: String })]),
    }),
  )
  const old = { nested: { names: { old: '旧' } }, mode: { first: '第一种' } }
  const edit = { nested: { names: { current: '新' } }, mode: { second: '第二种' } }
  assert.deepEqual(mergePluginSettings(old, edit, fields), edit)
  assert.deepEqual(
    instanceSettings({ ...old, instances: [{ id: 'two', config: edit }] }, fields, 'two'),
    edit,
  )
  const incoming = { demo: edit }
  const merged = {
    demo: {
      nested: { names: { ...old.nested.names, ...edit.nested.names } },
      mode: { ...old.mode, ...edit.mode },
    },
  }
  restorePluginSettings(merged, { demo: old }, incoming, new Map([['demo', fields]]))
  assert.deepEqual(merged.demo, edit)
})

test('动态单选保留配置值，支持替换来源、异步草稿和卸载', async () => {
  const field = Schema.dynamic('fonts').default('old')
  assert.equal(validateSchema(field, undefined).value, 'old')
  assert.equal(validateSchema(field, 'custom').value, 'custom')
  assert.equal(validateSchema(field, []).ok, false)
  assert.deepEqual(schemaToField(field, 'font').dynamic, { source: 'fonts' })
  const registry = new DynamicSchemas()
  const cleanups = []
  const plugin = registry.forPlugin({}, (fn) => cleanups.push(fn))
  plugin.set('fonts', Schema.union([Schema.const('a').description('字体 A')]))
  assert.equal((await registry.options('fonts', {}))[0].label, '字体 A')
  plugin.set('fonts', async ({ family }) => Schema.union([family]))
  assert.deepEqual(await registry.options('fonts', { family: 'b' }), [{ value: 'b', label: 'b' }])
  assert.equal(cleanups.length, 1)
  cleanups[0]()
  await assert.rejects(registry.options('fonts', {}), /未启用/)
})
