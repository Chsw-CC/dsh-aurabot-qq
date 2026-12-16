import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  validateSongClip,
  selectedWindow,
  SongClipError,
  clipCacheParts,
  clipFade,
} from '../../packages/modules/song/audio/segment.ts'
import { parseSingRequest } from '../../packages/modules/song/audio/command.ts'
let module, normalize, root
before(async () => {
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'song-segment-'))
  root = mkdtempSync(join(tmpdir(), 'song-root-'))
  module = await import('../../packages/modules/song/index.ts')
  ;({ normalize } = await import('../../src/core/config/index.ts'))
})
test('片段不改旧默认；时长单独填写从头，开始单独填写用上限', () => {
  assert.deepEqual(validateSongClip({}, 120), { ok: true, clip: null })
  assert.deepEqual(validateSongClip({ durationSec: 30 }, 120).clip, {
    startSec: 0,
    durationSec: 30,
  })
  assert.deepEqual(validateSongClip({ startSec: 60 }, 120).clip, { startSec: 60, durationSec: 120 })
  for (const o of [
    { startSec: -1 },
    { startSec: 86401 },
    { startSec: 1.5 },
    { startSec: null },
    { startSec: '60' },
    { durationSec: 0 },
    { durationSec: 121 },
    { durationSec: NaN },
    { durationSec: Infinity },
    { durationSec: '30' },
  ])
    assert.equal(validateSongClip(o, 120).ok, false, JSON.stringify(o))
})
test('歌尾截短；越界或读不到时长不能退回整首', () => {
  assert.deepEqual(selectedWindow(74, { startSec: 60, durationSec: 30 }), { start: 60, length: 14 })
  for (const dur of [0, NaN, Infinity, 60])
    assert.throws(() => selectedWindow(dur, { startSec: 60, durationSec: 30 }), SongClipError)
})
test('不同片段缓存分开；旧缓存不变；短片段淡入淡出不覆盖全段', () => {
  const c = { maxVoiceSec: 120, clipStart: 'auto' }
  assert.deepEqual(clipCacheParts(null, c), [120, 'auto'])
  assert.notDeepEqual(
    clipCacheParts({ startSec: 0, durationSec: 30 }, c),
    clipCacheParts({ startSec: 60, durationSec: 30 }, c),
  )
  assert.notDeepEqual(
    clipCacheParts({ startSec: 0, durationSec: 30 }, c),
    clipCacheParts({ startSec: 0, durationSec: 60 }, c),
  )
  assert.equal(clipFade(1), 'afade=t=in:d=0.25,afade=t=out:st=0.75:d=0.25')
  assert.equal(clipFade(120), 'afade=t=in:d=1.5,afade=t=out:st=117:d=3')
})
test('/sing 兼容旧语法，支持参数顺序，拒绝重复或误放而不制作', async () => {
  assert.deepEqual(parseSingRequest('红日 李克勤 +12'), { song: '红日 李克勤', pitch: 12 })
  for (const s of ['红日 李克勤 +12 开始=60 时长=30', '红日 李克勤 时长=30 开始=60 +12'])
    assert.deepEqual(parseSingRequest(s), {
      song: '红日 李克勤',
      pitch: 12,
      startSec: 60,
      durationSec: 30,
    })
  for (const arg of [
    '红日 开始=1 开始=2',
    '红日 时长=abc',
    '红日 开始=-1',
    '开始=60 红日',
    '红日 +12 +3 时长=30',
  ])
    assert.ok(parseSingRequest(arg).error)
})
test('制作队列固定账号和权限；面板、指令与工具共用片段参数', async () => {
  const cfg = normalize({
    enabled: true,
    owners: [{ platform: 'sandbox', userId: 'owner' }],
    song: { enabled: false, root: '', ownerOnly: true, maxVoiceSec: 120 },
    ext: { song: { enabled: true, ownerOnly: false, root, maxVoiceSec: 300, registerCommands: true } },
  })
  const target = { platform: 'sandbox', botId: 'sandbox', type: 'private', id: 'owner' }
  const bot = {
    id: 'sandbox',
    platform: 'sandbox',
    status: 'online',
    selfId: 'A',
    supports: () => true,
  }
  const routes = new Map(),
    requests = [],
    sent = [],
    disposal = []
  const file = join(root, 'fixture.wav')
  const audio = readFileSync(new URL('../../data/assets/service-probe.wav', import.meta.url))
  writeFileSync(file, audio)
  const events = []
  bot.sendMessage = async (id, content) => {
    sent.push([{ ...target, type: 'group', id }, content])
    return true
  }
  let tool,
    command,
    advance,
    rank = 4
  let probe = false
  let probeCalled = false
  const local = {
    active: (name) => probe && name === 'song',
    async call(name, { input, output }) {
      assert.equal(name, 'song')
      assert.deepEqual(readFileSync(input), audio)
      writeFileSync(output, audio)
      probeCalled = true
      return { file: output }
    },
  }
  const renderer = {
    async render(input, { signal }) {
      assert.equal(signal.aborted, false)
      requests.push(input)
      await new Promise((r) => {
        advance = r
      })
      return { file, pitch: input.pitch ?? 0, voice: 'mock' }
    },
  }
  bot.sendPrivateMessage = async (id, m) => {
    sent.push([{ ...target, id }, m])
    return true
  }
  const ctx = {
    scope: { isActive: true },
    root: { config: cfg },
    dataDir: () => root,
    logger: { info() {}, warn() {} },
    on: (event, f) => {
      if (event === 'dispose') disposal.push(f)
    },
    get: (id) => ({ 'song-renderer': renderer, 'local-scripts': local })[id],
    provide() {},
    emit: (name, data) => events.push([name, data]),
    tool: (f) => {
      tool = f
    },
    defineTool: (x) => x,
    command: () => ({
      alias: () => ({
        action: (f) => {
          command = f
        },
      }),
    }),
    services: { get: () => ({ level: ({ id }) => (id === 'owner' ? rank : 1) }) },
    bots: { get: () => bot, list: () => [bot] },
    server: { body: async (b) => b, get: (p, f) => routes.set(p, f), post: (p, f) => routes.set(p, f) },
    h: { voice: (url) => ({ type: 'voice', url }) },
    text: { sent: (v) => v === true },
  }
  const studio = module.apply(ctx)
  async function finish() {
    advance()
    for (let i = 0; i < 100 && studio.status().current; i++)
      await new Promise((r) => setTimeout(r, 5))
    assert.equal(studio.status().current, null)
  }
  const { configForBot } = await import('../../src/core/config/bot-overrides.ts')
  const { withActiveBot } = await import('../../src/core/module/context/bot-scope.ts')
  const status = await routes.get('/song/status')()
  assert.equal(status.enabled, true)
  assert.equal(status.ready, true)
  assert.equal(status.root, root)
  const group = { ...target, type: 'group', id: 'group' }
  const build = where => withActiveBot(where, () => tool({ target: where, chat: { userId: 'owner' } }))
  const key = JSON.stringify([target.platform, target.botId])
  cfg.botOverrides.song = { [key]: { config: { enabled: false } } }
  assert.deepEqual(build(group), [])
  delete cfg.botOverrides.song
  assert.equal(configForBot(cfg, 'song', target).maxVoiceSec, 300)
  assert.equal(build(group).name, 'song_cover')
  const spec = build(target)
  assert.equal(spec.properties.start_sec.type, 'integer')
  assert((await spec.execute({ song: '红日', start_sec: 60, duration_sec: 30 })).ok)
  assert.deepEqual(requests[0].clip, { startSec: 60, durationSec: 30 })
  bot.selfId = 'B'
  await finish()
  assert.equal(sent.length, 0)
  assert((await routes.get('/song/request')({ song: '红日', startSec: 12, durationSec: 7 })).ok)
  assert.deepEqual(requests[1].clip, { startSec: 12, durationSec: 7 })
  await finish()
  assert.deepEqual(sent[0][0], target)
  await command({
    session: { authority: 4, bot, target, userId: 'owner', send() {} },
    rawArgs: '晴天 +2 开始=1 时长=4',
  })
  assert.equal(requests[2].pitch, 2)
  rank = 1
  await finish()
  assert.equal(sent.length, 1)
  assert.equal((await spec.execute({ song: '红日' })).ok, false)
  assert.equal(
    (await routes.get('/song/request')({ song: '测试', target: { ...target, id: 'other' } })).ok,
    false,
  )
  cfg.song.ownerOnly = false
  assert.deepEqual(tool({ target, chat: { userId: 'owner' } }), [])
  let notice
  await command({
    session: { authority: 1, bot, target, userId: 'owner', send: (text) => { notice = text } },
    rawArgs: '红日',
  })
  assert.match(notice, /翻唱需要二级权限/)
  rank = 2
  const member = tool({ target, chat: { userId: 'owner' } })
  assert.equal((await member.execute({ song: '红日' })).ok, true)
  await finish()
  assert.equal(sent.length, 2)
  const result = await build(group).execute({
    song: '海阔天空', acapella: true, pitch: -2, start_sec: 10, duration_sec: 150,
  })
  assert.equal(result.ok, true)
  assert.deepEqual(requests.at(-1).clip, { startSec: 10, durationSec: 150 })
  assert.equal(requests.at(-1).acapella, true)
  assert.equal(requests.at(-1).pitch, -2)
  await finish()
  assert.deepEqual(sent.at(-1)[0], group)
  assert.equal(sent.at(-1)[1].type, 'voice')
  assert.equal(sent.at(-1)[1].attrs.url === 'data:audio/wav;base64,' + audio.toString('base64'), true)
  assert.equal(events.at(-1)[0], 'song/sung')
  assert.deepEqual(events.at(-1)[1].target, group)
  probe = true
  await studio.testService()
  assert.ok(probeCalled)
  for (const off of disposal) off()
})
test('错误参数在探测和排队前拒绝', async () => {
  const { createSongStudio } = await import('../../packages/modules/song/studio/index.ts')
  const s = createSongStudio({
    getConfig: () => normalize({ song: { enabled: true, root } }),
    log: { warn() {}, info() {} },
  })
  assert.match(s.request({ song: '红日', durationSec: 121 }).message, /最多唱/)
  assert.equal(s.status().current, null)
  assert.deepEqual(s.status().queue, [])
})
test('失败口语不得带 Windows / WSL 路径或堆栈', () => {
  for (const line of [
    '文件 C:\\Users\\Admin\\voice.pth 不存在',
    '读不到 /home/user/voice.pth',
    '读不到/home/user/voice.pth',
    '读不到 \\\\host\\share\\voice.pth',
    'Error: bad',
    'Traceback (most recent call last)',
  ])
    assert.equal(module.cleanFailLine(line), '', line)
  assert.equal(module.cleanFailLine('这次没唱成，稍后再试吧。'), '这次没唱成，稍后再试吧。')
})
