import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

test('市场离线导入仅创建本地资源，不能覆盖、执行、切换或跨站写入', async (t) => {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-local-import-'))
  const env = { ...process.env }
  process.env.AURABOT_DATA_DIR = dir
  process.env.AURABOT_WORKSPACE = join(dir, 'ws')
  mkdirSync(join(dir, 'ws'))
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', userId: '10000001' }],
    }),
  )
  const fake = createFakeDsh({ brain: async () => 'ok' })
  fake.ctx.webServer.port = 5099
  const { apply } = await import('../../packages/app/index.ts')
  t.after(async () => {
    await fake.dispose()
    delete globalThis.__marketImportProbe
    for (const key of ['AURABOT_DATA_DIR', 'AURABOT_WORKSPACE']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  const api = apply(fake.ctx)
  await api.ready
  const script = '/modules/scripts/import'
  const persona = '/persona/import'
  const headers = { 'content-type': 'application/json', origin: 'http://127.0.0.1:5099' }
  const post = async (path, filename, raw) =>
    (await fake.call(path, { filename, raw }, headers, '127.0.0.1')).json()
  const raw = `import { Schema } from 'aurabot'
    globalThis.__marketImportProbe = 'loaded'
    export const config = Schema.object({ greeting: Schema.string().default('你好') })
    export function apply() { globalThis.__marketImportProbe = 'started' }`
  for (const [path, filename] of [
    [script, 'local-demo.js'],
    [persona, 'moon.md'],
  ]) {
    const blocked = await fake.call(
      path,
      { filename, raw },
      {
        ...headers,
        origin: 'https://other.example',
      },
      '127.0.0.1',
    )
    assert.equal(blocked.status, 403)
    for (const [name, content] of [
      ['../' + filename, raw],
      ['bad.txt', raw],
      [filename, ' '],
      [filename, '文'.repeat(90000)],
      [filename, 'a\0b'],
    ])
      assert.equal((await post(path, name, content)).ok, false)
  }
  for (const content of ['export function apply(', 'console.log("export function apply()")']) {
    assert.equal((await post(script, 'bad.js', content)).ok, false)
  }
  assert.equal((await post(script, 'chat.js', raw)).ok, false)
  const result = await post(script, 'Local Demo.mjs', raw)
  assert.equal(result.ok, true, result.message)
  assert.equal(result.id, 'local-demo')
  const scriptStatus = api.modules.status().find((m) => m.id === result.id)
  assert.equal(scriptStatus.enabled, false)
  assert.equal(scriptStatus.defaults.greeting, '你好')
  assert.equal((await post(script, 'local-demo.js', raw + '\n')).ok, false)
  const { userDir } = await import('../../src/core/module/loader.ts')
  assert.equal(readFileSync(join(userDir(), 'local-demo.js'), 'utf8'), raw)
  assert.equal(globalThis.__marketImportProbe, undefined)

  const { readPersona } = await import('../../src/persona/personas.ts')
  const current = api.getConfig().persona.current
  const builtin = readPersona('dafeiyu').raw
  assert.equal((await post(persona, 'moon.md', '---\nname: 无正文\n---\n')).ok, false)
  const card = '---\nname: 月亮\nx-note: 原样保存\n---\n星空'
  assert.equal((await post(persona, 'moon.md', card)).id, 'moon')
  assert.equal((await post(persona, 'moon.markdown', '另一个人格')).id, 'moon-2')
  assert.equal(readPersona('moon').raw, card)
  assert.equal(readPersona('moon-2').body, '另一个人格')
  assert.equal(readPersona('dafeiyu').raw, builtin)
  assert.equal(api.getConfig().persona.current, current)
})
