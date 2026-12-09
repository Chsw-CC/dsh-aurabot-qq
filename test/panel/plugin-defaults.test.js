import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'

test('读取插件默认配置不落盘，保存接受后续编辑并保留其他插件及实例', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-defaults-'))
  process.env.AURABOT_DATA_DIR = root
  process.env.AURABOT_WORKSPACE = join(root, 'ws')
  const file = join(root, 'config.json')
  const instances = [{ id: 'second', config: { custom: 'keep' } }]
  writeFileSync(
    file,
    JSON.stringify({
      voice: { enabled: false, engine: 'windows', autoChance: 0 },
      modules: { sandbox: { enabled: false } },
      ext: { voice: { obsolete: true, instances }, other: { token: 'fixture' } },
    }),
  )
  const fake = createFakeDsh({ brain: async () => '' })
  t.after(() => {
    fake.dispose()
    cleanupDir(root)
  })
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready

  const snapshot = () => {
    const config = join(root, 'config')
    return readdirSync(config, { recursive: true })
      .filter((path) => path.endsWith('.json'))
      .sort()
      .map((path) => [
        path,
        statSync(join(config, path)).mtimeMs,
        readFileSync(join(config, path), 'utf8'),
      ])
  }
  const before = snapshot()
  assert.ok(before.length > 1)
  const defaults = (await fake.call('/modules/default-settings', { id: 'voice' })).json()
  assert.equal(defaults.ok, true)
  assert.equal(defaults.sections.voice.enabled, false)
  assert.equal(defaults.sections.voice.autoChance, 0)
  assert.deepEqual(snapshot(), before)
  const saved = (
    await fake.call('/save', {
      _resetModules: ['voice'],
      voice: { ...defaults.sections.voice, autoChance: 0.18 },
    })
  ).json()
  assert.notEqual(saved.ok, false)
  const cfg = app.getConfig()
  assert.equal(cfg.voice.autoChance, 0.18)
  assert.equal(cfg.voice.engine, defaults.sections.voice.engine)
  assert.deepEqual(cfg.ext.voice.instances, instances)
  assert.equal(cfg.ext.voice.obsolete, undefined)
  assert.equal(cfg.ext.other.token, 'fixture')
  assert.equal(cfg._resetModules, undefined)
  assert.equal(defaults.preview.changed, true)
  assert.equal((await fake.call('/save', { _resetModules: ['voice'] })).json().ok, true)
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await fake.call('/modules/default-settings', { id: 'voice' })).json().preview.changed,
      false,
    )
})

test('恢复视频配置只重置共享超时，保留其他本地脚本及开关', async () => {
  const { normalize } = await import('../../src/core/config/state/normalize.ts')
  const { moduleDefaults, resetModuleBase, resetPreview } = await import(
    '../../packages/app/panel/system/module-defaults.ts'
  )
  const cfg = normalize({ local: { video: true, tts: true, videoTimeoutMin: 77 } })
  const mod = { builtin: true, id: 'video', defaults: {} }
  const { shared } = moduleDefaults(mod, cfg)
  assert.deepEqual(shared, { local: { videoTimeoutMin: 20 } })
  assert.equal(resetPreview(mod, cfg, new Map()).changed, true)
  const next = resetModuleBase(cfg, mod)
  assert.deepEqual(next.local, { ...cfg.local, videoTimeoutMin: 20 })
  assert.equal(cfg.local.videoTimeoutMin, 77)
  assert.equal(resetPreview(mod, next, new Map()).changed, false)
})

test('启用只提交插件开关，配置与并发编辑保持为草稿', async () => {
  const { pluginChange } = await import('../../client/core/ui/plugin-draft.ts')
  const mod = { id: 'author/music', builtin: false }
  const base = {
    theme: 'light',
    modules: {},
    ext: { [mod.id]: { token: '', command: 'music' }, other: { value: 1 } },
  }
  const draft = structuredClone(base)
  draft.theme = 'dark'
  draft.ext.other.value = 2
  draft.ext[mod.id] = { token: 'fixture', command: 'play' }
  const change = pluginChange(mod, true, base, draft)
  assert.equal(change.hasDraft, true)
  assert.deepEqual(change.patch, { modules: { [mod.id]: { enabled: true } } })
  const saved = structuredClone(base)
  saved.modules[mod.id] = { enabled: true }
  saved.ext[mod.id] = { token: '', tokenSet: true, command: 'play' }
  const current = structuredClone(draft)
  current.ext[mod.id].command = 'newer'
  const next = change.reconcile(current, saved)
  assert.deepEqual(next.ext[mod.id], { token: 'fixture', command: 'newer' })
  assert.equal(next.ext.other.value, 2)
  assert.equal(next.theme, 'dark')
  const nextBase = change.reconcile(base, saved)
  assert.equal(nextBase.ext.other.value, 1)
  assert.equal(nextBase.theme, 'light')
})
