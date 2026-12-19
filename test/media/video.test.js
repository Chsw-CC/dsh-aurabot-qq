import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cleanupDir } from '../helpers/cleanup.js'
import { DeliveryError } from '../../src/core/bot/delivery.ts'
import { memoryLine } from '../../packages/modules/memory/engine/index.ts'
import {
  apply,
  videoFile,
  videoReady,
  minimaxBody,
  customRequestParts,
  clampResolution,
  fillJson,
  fillUrl,
} from '../../packages/modules/video/index.ts'
import { SLOTS } from '../../src/local/index.ts'
import { schemaToSettings } from '../../src/core/config/shape/schema.ts'
import { readClientSource } from '../helpers/client-source.js'
import { hostCtx } from '../helpers/chat-facade.js'

const root = mkdtempSync(join(tmpdir(), 'aurabot-video-'))
const mp4 = join(root, 'preview.mp4')
writeFileSync(mp4, Buffer.from('000000146674797069736f6d0000020069736f6d', 'hex'))
after(() => cleanupDir(root))

function setup({
  owner = true,
  rank = owner ? 4 : 1,
  result = mp4,
  active = true,
  sendFails = false,
  confirm = false,
  enhance = false,
  provider = 'local',
  minimaxKey = '',
  customReady = false,
  asked = [],
  selfView = false,
} = {}) {
  const sent = [],
    calls = [],
    rules = []
  let tool,
    middleware,
    finish,
    sendersOwner = owner
  const done = new Promise((resolve) => {
    finish = resolve
  })
  const bot = {
    id: 'one',
    selfId: '42',
    status: 'online',
    supports: () => true,
    sendPrivateMessage: sendTo,
    sendMessage: sendTo,
  }
  const target = { platform: 'sandbox', botId: 'one', type: 'private', id: '7' }
  const chat = { chatId: 'private:7#qq/adapter-onebot', userId: '7', kind: 'private' }
  const config = {
    enabled: true,
    video: {
      provider,
      confirm,
      enhance,
      selfView,
      minimax: { apiKey: minimaxKey },
      custom: {
        createUrl: customReady ? 'https://x/create' : '',
        queryUrl: customReady ? 'https://x/query/{taskId}' : '',
      },
    },
  }
  const local = {
    active: () => active,
    async call(slot, args) {
      calls.push({ slot, args })
      if (result instanceof Error) throw result
      return result
    },
  }
  async function sendTo(_target, el) {
    if (el.type === 'video' && sendFails) throw new DeliveryError('网关不收', 'rejected')
    sent.push(el.type === 'text' ? { text: el.attrs.content } : { element: el })
    if (el.type !== 'text' || el.attrs.content.includes('未能确认送达')) finish()
    return { ok: true }
  }
  const services = new Map()
  const ctx = {
    ...hostCtx({ local }),
    root: { config },
    provide: (name, fn) => services.set(name, fn),
    logger: { warn() {}, debug() {}, info() {} },
    bots: { get: () => bot },
    text: { sent: (v) => v?.ok === true },
    ask: async (opts) => {
      asked.push(opts)
      return '【扩写】镜头缓缓推进，暖光，胶片质感，大肥鱼在池塘里打滚，水面反光'
    },
    services: { get: () => ({ level: ({ id }) => (id === '7' ? rank : 1) }) },
    turnFromOwner: () => sendersOwner,
    on() {},
    prompt: { section() {}, context() {}, append() {} },
    rule: (f) => rules.push(f),
    tool: (f) => {
      tool = f
    },
    middleware: (f) => {
      middleware = f
    },
    setTimeout: () => () => {},
  }
  apply(ctx)
  return {
    calls,
    rules,
    sent,
    done,
    config,
    chat,
    services,
    bot,
    get: (origin = chat) => tool({ target, chat: origin, sessionId: 's' }),
    say: (text, origin = chat, userId = origin.userId) =>
      middleware(
        {
          target,
          bot,
          userId,
          content: text,
          send: async (message) => sendTo(target, { type: 'text', attrs: { content: message } }),
        },
        () => false,
      ),
    setSenders: (v) => {
      sendersOwner = v
    },
  }
}

test('video 槽位默认等 20 分钟', () => {
  assert.equal(SLOTS.video.file, 'video.mjs')
  assert.equal(SLOTS.video.timeoutMs, 20 * 60_000)
})

test('脚本返回路径或 { file }', () => {
  assert.equal(videoFile('a.mp4'), 'a.mp4')
  assert.equal(videoFile({ file: 'b.mp4' }), 'b.mp4')
  assert.equal(videoFile(null), '')
})

test('三个接口各自的就绪判断', () => {
  const local = { active: () => false }
  const mk = (patch) => ({
    video: { minimax: { apiKey: '' }, custom: { createUrl: '', queryUrl: '' }, ...patch },
  })
  assert.equal(videoReady(mk({ provider: 'local' }), { active: () => true }), true)
  assert.equal(videoReady(mk({ provider: 'local' }), local), false)
  assert.equal(videoReady(mk({ provider: 'minimax' }), local), false)
  assert.equal(videoReady(mk({ provider: 'minimax', minimax: { apiKey: 'k' } }), local), true)
  assert.equal(videoReady(mk({ provider: 'custom' }), local), false)
  assert.equal(
    videoReady(mk({ provider: 'custom', custom: { createUrl: 'a', queryUrl: 'b' } }), local),
    true,
  )
})

test('MiniMax 请求体：文生视频必须给具体比例，首帧用例自适应', () => {
  const cfg = {
    video: { minimax: { model: 'MiniMax-H3', resolution: '2K', duration: 5, ratio: 'adaptive' } },
  }
  const t2v = minimaxBody({ prompt: '猫', seconds: 6, image: '', cfg })
  assert.equal(t2v.ratio, '16:9')
  assert.equal(t2v.duration, 6)
  assert.equal(t2v.resolution, '2K')
  assert.deepEqual(t2v.content, [{ type: 'text', text: '猫' }])

  const i2v = minimaxBody({ prompt: '猫', seconds: 6, image: 'data:image/jpeg;base64,xx', cfg })
  assert.equal(i2v.ratio, 'adaptive')
  assert.deepEqual(i2v.content[1], {
    type: 'image_url',
    image_url: { url: 'data:image/jpeg;base64,xx' },
    role: 'first_frame',
  })
})

test('MiniMax：2K 只给 H3，时长夹到 4~15（Max 5 起）', () => {
  assert.equal(clampResolution('MiniMax-H3', '2K'), '2K')
  assert.equal(clampResolution('MiniMax-H3-Lite', '2K'), '768P')
  const lite = minimaxBody({
    prompt: 'x',
    seconds: 30,
    image: '',
    cfg: { video: { minimax: { model: 'MiniMax-H3-Lite', duration: 5 } } },
  })
  assert.equal(lite.duration, 15)
  const max = minimaxBody({
    prompt: 'x',
    seconds: 1,
    image: '',
    cfg: { video: { minimax: { model: 'MiniMax-H3-Max', duration: 5 } } },
  })
  assert.equal(max.duration, 5)
})

test('自定义接口：JSON 体转义、地址编码、任务 ID 进轮询地址', () => {
  assert.equal(fillJson('{"p":"{prompt}"}', { prompt: 'a"b\nc' }), '{"p":"a\\"b\\nc"}')
  assert.equal(fillUrl('https://x/{q}', { q: 'a b&c' }), 'https://x/a%20b%26c')

  const cfg = {
    video: {
      custom: {
        createUrl: 'https://x/create?q={prompt}',
        queryUrl: 'https://x/t/{taskId}',
        createMethod: 'POST',
        headers: 'Authorization: Bearer t',
        body: '{"prompt":"{prompt}","n":{seconds}}',
        taskIdPath: 'id',
        statusPath: 'status',
        urlPath: 'out.url',
      },
    },
  }
  const parts = customRequestParts({ prompt: 'a"b', seconds: 5, image: '', cfg })
  assert.equal(parts.method, 'POST')
  assert.equal(parts.createUrl, 'https://x/create?q=a%22b')
  assert.equal(parts.queryUrl, 'https://x/t/')
  assert.deepEqual(parts.headers, { Authorization: 'Bearer t' })
  assert.equal(parts.body, '{"prompt":"a\\"b","n":5}')
  const withTask = customRequestParts({ prompt: 'x', seconds: 5, image: '', cfg, taskId: 'T1' })
  assert.equal(withTask.queryUrl, 'https://x/t/T1')
})

test('关掉确认时：工具马上返回，做好后自动按视频发回聊天', async () => {
  const s = setup({ confirm: false })
  const r = await s.get().execute({ prompt: '一条鱼', seconds: '3' })
  assert.equal(r.ok, true)
  await s.done
  assert.equal(s.calls[0].slot, 'video')
  const { element } = s.sent.find((x) => x.element)
  assert.equal(element.type, 'video')
  assert.match(element.attrs.url, /^data:video\/mp4;base64,/)
})

test('开着确认时：先发描述等确认，确认后才生成', async () => {
  const s = setup({ confirm: true })
  const r = await s.get().execute({ prompt: '一条鱼', seconds: '5' })
  assert.equal(r.ok, true)
  assert.match(r.message, /等确认/)
  assert.equal(s.calls.length, 0)
  assert.ok(s.sent.some((x) => x.text && x.text.includes('要按这段生成视频吗')))

  assert.equal(await s.say('这个多少钱'), false)
  assert.equal(await s.say('确认'), true)
  await s.done
  assert.equal(s.calls.length, 1)
  assert.ok(s.sent.some((x) => x.element))
})

test('等确认期间不接受新的生成请求', async () => {
  const s = setup({ confirm: true })
  await s.get().execute({ prompt: '一条鱼' })
  assert.equal((await s.get().execute({ prompt: '另一条' })).ok, false)
  await s.say('取消')
})

test('取消不生成', async () => {
  const s = setup({ confirm: true })
  await s.get().execute({ prompt: '一条鱼' })
  assert.equal(await s.say('取消'), true)
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(s.calls.length, 0)
  assert.ok(s.sent.some((x) => x.text && x.text.includes('那不生成')))
})

test('别人不能替发起人确认', async () => {
  const s = setup({ confirm: true, owner: true })
  await s.get().execute({ prompt: '一条鱼' })
  s.setSenders(false)
  assert.equal(await s.say('确认', s.chat, '999'), false)
  assert.equal(s.calls.length, 0)
  await s.say('取消')
})

test('提示词扩写：开着时把扩写结果交给生成接口', async () => {
  const asked = []
  const s = setup({ confirm: false, enhance: true, asked })
  await s.get().execute({ prompt: '一条鱼在池塘里', seconds: '5' })
  await s.done
  assert.equal(asked.length, 1)
  assert.match(s.calls[0].args.prompt, /^【扩写】/)
})

test('发视频失败时改发文件', async () => {
  const s = setup({ sendFails: true, confirm: false })
  await s.get().execute({ prompt: '一条鱼' })
  await s.done
  assert.equal(s.sent.find((x) => x.element).element.type, 'file')
})

test('失败时告诉对方', async () => {
  const s = setup({ result: new Error('显存不够'), confirm: false })
  await s.get().execute({ prompt: '一条鱼' })
  await s.done
  assert.ok(s.sent.some((x) => x.text && /未能确认送达/.test(x.text)))
})

test('二级用户可生成视频，一级、后台会话和没配好时没有工具', async () => {
  const member = setup({ owner: false, rank: 2 })
  assert.ok((await member.get().execute({ prompt: '鱼' })).ok)
  await member.done
  assert.equal(member.calls.length, 1)
  const s = setup({ owner: false })
  assert.deepEqual(s.get(), [])
  assert.equal(s.calls.length, 0)
  assert.deepEqual(s.get({ chatId: 'system:x', kind: 'system' }), [])
  const off = setup({ active: false })
  assert.deepEqual(off.get(), [])
  const allowed = setup()
  assert.match(allowed.get().description, /等待生成/)
  allowed.bot.supports = (_cap, type) => type === 'group'
  assert.deepEqual(allowed.get(), [])
})

test('一次只跑一段', async () => {
  const s = setup({ confirm: false })
  await s.get().execute({ prompt: 'a' })
  assert.equal((await s.get().execute({ prompt: 'b' })).ok, false)
  await s.done
})

test('视频页使用同一份配置声明呈现接口分支和共用超时', async () => {
  const { config } = await import('../../packages/modules/video/config.ts')
  const fields = schemaToSettings(config)
  const paths = (provider) =>
    fields
      .filter((field) => !field.when || field.when['video.provider'] === provider)
      .map((field) => field.key)
  assert.ok(paths('local').includes('local.video'))
  assert.ok(paths('minimax').includes('video.minimax.apiKey'))
  assert.ok(!paths('minimax').includes('video.custom.headers'))
  assert.ok(!paths('custom').includes('video.custom.createUrl'))
  for (const provider of ['local', 'minimax', 'custom']) {
    assert.ok(paths(provider).includes('local.videoTimeoutMin'))
    assert.ok(paths(provider).includes('video.confirm'))
  }
  const c = readClientSource()
  assert.match(c, /video: rootConfigPage\(videoConfig,/)
  assert.match(c, /video: \['video', 'local'\],/)
})

test('记忆行带 QQ 号，重名分得清；已经带了就不重复', () => {
  assert.match(
    memoryLine({ at: Date.now(), text: '喜欢吃辣', aboutName: '小明', about: '123' }),
    /\[小明\(123\)\] 喜欢吃辣/,
  )
  assert.match(
    memoryLine({ at: Date.now(), text: 'x', aboutName: '小明(123)', about: '123' }),
    /\[小明\(123\)\] x/,
  )
  assert.match(
    memoryLine({ at: Date.now(), text: 'x', aboutName: '小明', about: '' }),
    /\[小明\] x/,
  )
})
