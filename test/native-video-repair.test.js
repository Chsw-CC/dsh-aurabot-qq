import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Script } from 'node:vm'
import { nativeVideoDigest } from '../src/bili/native-vision.js'
import { lookWithVision } from '../src/bili/vision.js'
import { resultCacheKey } from '../src/modules/video-understand/engine.js'
import { normalize, mergeFromPanel, migrateRetiredVideoSettings, publicConfig } from '../src/core/config.js'

const settings = { nativeEnabled: true, maxDurationSec: 60 }

test('B站原生路线下载后调用视频理解模块，带 Referer 且清理临时文件', async () => {
  let file, argsSeen, optionsSeen
  const spawnImpl = (_bin, args) => {
    argsSeen = args
    file = args.at(-1)
    writeFileSync(file, Buffer.alloc(2048, 1))
    const proc = new EventEmitter()
    proc.stderr = new EventEmitter()
    proc.kill = () => {}
    queueMicrotask(() => proc.emit('close', 0))
    return proc
  }
  const result = await nativeVideoDigest({ info: { duration: 20 }, url: 'https://cdn.example.test/a.m4s', ffmpeg: 'ffmpeg', spawnImpl,
    useVideoUnderstand: () => ({ canWatchNative: async (duration) => duration === 20, understand: async (input, options) => {
      assert.equal(input.path, file)
      assert.ok(existsSync(file))
      optionsSeen = options
      return { transcript: { source: 'native', text: '画面里有一只猫。' } }
    } }),
  })
  assert.equal(result, '画面里有一只猫。')
  assert.match(argsSeen[argsSeen.indexOf('-headers') + 1], /Referer: https:\/\/www\.bilibili\.com\/\r\n/)
  assert.equal(optionsSeen.native, true)
  assert.equal(optionsSeen.visual, false)
  assert.equal(optionsSeen.preferAsr, false)
  assert.equal(existsSync(file), false)
})

test('视频理解模块拒绝整段请求时跳过 B 站下载', async () => {
  let checked = 0
  const result = await nativeVideoDigest({
    info: { duration: 61 }, url: 'https://cdn.example.test/a.mp4', ffmpeg: 'ffmpeg',
    spawnImpl: () => assert.fail('不应下载'),
    useVideoUnderstand: () => ({ understand: async () => assert.fail('不应提交视频'), canWatchNative: async (duration) => {
      assert.equal(duration, 61)
      checked++
      return false
    } }),
  })
  assert.equal(checked, 1)
  assert.equal(result, '')
})

test('B站只把完整流送原生路线，分段流退回抽帧', async () => {
  let nativeCalls = 0
  const full = { bili: { vision: true, visionFrames: 1 }, ext: { 'video-understand': settings } }
  const common = { dsh: {}, info: { bvid: 'BV1xx411c7mD', cid: 1, duration: 10 }, getConfig: () => full, log: { debug() {} },
    useVideoUnderstand: () => ({ canWatchNative: async () => true, understand() {} }),
    deps: { findFfmpeg: () => 'ffmpeg', assertPublicUrl: async () => {}, canSeeImages: async () => true,
      nativeVideoDigest: async () => { nativeCalls++; return '原生画面' }, grabFrame: async () => Buffer.from('frame'), describeFrames: async () => '抽帧画面' } }
  const one = await lookWithVision({ ...common, api: { playurl: async () => ({ video: [{ baseUrl: 'https://cdn.example.test/a', codecs: 'avc' }] }) } })
  assert.equal(one.text, '原生画面')
  assert.equal(one.source, 'native')
  assert.equal(nativeCalls, 1)
  const parts = await lookWithVision({ ...common, api: { playurl: async () => ({ durl: [{ url: 'https://cdn.example.test/1', length: 5000 }, { url: 'https://cdn.example.test/2', length: 5000 }] }) } })
  assert.equal(parts.text, '抽帧画面')
  assert.equal(nativeCalls, 1)
})

test('DSH 服务商、模型 ID、提示词和时长上限影响原生缓存键', () => {
  const opt = { native: true, prompt: 'A', visual: false }
  const chat = { provider: 'route-one', model: 'video-model' }
  const key = (models = { chat }, options = opt, config = settings) => resultCacheKey('same-video', config, options, models)
  assert.notEqual(key(), key({ chat: { ...chat, model: 'other' } }))
  assert.notEqual(key(), key({ chat: { ...chat, provider: 'route-two' } }))
  const video = { provider: 'video-route', model: 'different-model' }
  assert.notEqual(key(), key({ chat, video }))
  assert.equal(key({ chat, video }), key({ chat: { ...chat, model: 'new-chat' }, video }))
  assert.notEqual(key(), key(undefined, { ...opt, prompt: 'B' }))
  assert.notEqual(key(), key(undefined, { ...opt, visual: true }))
  assert.notEqual(key(), key(undefined, opt, { ...settings, maxDurationSec: 90 }))
})

test('启动清除旧视频线路字段，保留现有聊天模型和时长设置', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-video-migration-'))
  const previousDir = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(() => {
    if (previousDir === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previousDir
    rmSync(root, { recursive: true, force: true })
  })
  const raw = { model: { provider: 'dsh-route', model: 'current', videoModel: { provider: 'old', model: 'old' } },
    ext: { 'video-understand': { ...settings, nativeBaseUrl: 'https://old.example.test', nativeModel: 'old', nativeApiKey: 'unused-test-value',
      visualChannel: 'third', visualApiKey: 'old-visual', asrModel: 'old-asr' }, isolated: { nativeApiKey: 'another-module' } } }
  const path = join(root, 'config.json')
  writeFileSync(path, JSON.stringify(raw))
  assert.equal(migrateRetiredVideoSettings(), true)
  assert.equal(migrateRetiredVideoSettings(), false)
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(saved.model, { provider: 'dsh-route', model: 'current' })
  assert.deepEqual(saved.ext['video-understand'], settings)
  assert.deepEqual(saved.ext.isolated, raw.ext.isolated)
  const next = normalize(mergeFromPanel(normalize(saved), raw))
  assert.deepEqual(publicConfig(next).ext['video-understand'], settings)
  const video = { provider: 'video-route', model: 'ds-model' }
  const selected = normalize(mergeFromPanel(next, { model: { videoUnderstandingModel: video } }))
  assert.deepEqual(publicConfig(selected).model.videoUnderstandingModel, video)
  assert.equal(selected.model.provider, 'dsh-route')
  assert.equal(selected.model.model, 'current')
  const reset = normalize(mergeFromPanel(selected, { model: { videoUnderstandingModel: { provider: '', model: '' } } }))
  assert.deepEqual(reset.model.videoUnderstandingModel, { provider: '', model: '' })
  for (const [maxDurationSec, expected] of [[0, 0], [30, 30], ['', 7200], [-1, 7200], [90000, 86400]]) {
    const edited = { ext: { 'video-understand': { maxDurationSec } } }
    assert.equal(normalize(mergeFromPanel(next, edited)).ext['video-understand'].maxDurationSec, expected)
  }
})

test('Aurabot 面板注册依赖和入口完整', () => {
  const source = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')
  let loader
  const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }), Component: class {}, useState: (v) => [v, () => {}], useEffect: () => {}, useRef: (v) => ({ current: v }), useCallback: (f) => f, useMemo: (f) => f(), Fragment: 'fragment' }
  const env = { window: { __ModuleLoader__: { load: (v) => { loader = v } } }, console, setTimeout, clearTimeout, setInterval, clearInterval, AbortController }
  new Script(source).runInNewContext(env)
  const mod = loader.factory(() => React)
  assert.deepEqual(Array.from(mod.inject), ['slots'])
  const registrations = new Map()
  const slots = {
    inject: (_slot, register) => register(),
    register: (props, component) => registrations.set(props.name, { props, component }),
  }
  mod.apply({ get: (name) => name === 'slots' ? slots : undefined })
  assert.equal(registrations.get('main')?.props.key, 'aurabot')
  assert.equal(registrations.get('main')?.component, mod.AurabotPage)
  assert.equal(registrations.get('sidebar.panellist')?.props.label(), 'Aurabot')
  assert.equal(registrations.get('sidebar.panellist')?.component, mod.WhaleIcon)
})
