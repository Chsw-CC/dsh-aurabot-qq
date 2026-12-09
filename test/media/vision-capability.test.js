import { tempV2Dir } from '../helpers/v2-data.js'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { modelVision, canSeeImages, clearVisionCache } = await import('../../src/core/llm/index.ts')

const stub = (resolveModelInfo) => ({ llm: { resolveModelInfo }, get: () => null })

test('模型能力探测：支持 / 不支持 / 宿主没说', async () => {
  clearVisionCache()
  assert.equal(
    await modelVision(
      stub(async () => ({ inputModalities: ['text', 'image'] })),
      'p',
      'm',
    ),
    true,
    '声明了 image',
  )
  clearVisionCache()
  assert.equal(
    await modelVision(
      stub(async () => ({ inputModalities: ['text'] })),
      'p',
      'm',
    ),
    false,
    '只声明了 text',
  )
  clearVisionCache()
  assert.equal(
    await modelVision(
      stub(async () => ({})),
      'p',
      'm',
    ),
    null,
    '没声明 → 不知道',
  )
  clearVisionCache()
  assert.equal(
    await modelVision(
      stub(async () => {
        throw new Error('boom')
      }),
      'p',
      'm',
    ),
    null,
    '探测失败 → 不知道',
  )
  clearVisionCache()
  assert.equal(await modelVision({ get: () => null }, 'p', 'm'), null, '没有 llm 服务 → 不知道')
})

test('canSeeImages 用当前设置里的模型', async () => {
  clearVisionCache()
  const dsh = stub(async (p, m) => ({
    inputModalities: m === 'see' ? ['text', 'image'] : ['text'],
  }))
  assert.equal(await canSeeImages(dsh, { model: { provider: 'p', model: 'blind' } }), false)
  assert.equal(await canSeeImages(dsh, { model: { provider: 'p', model: 'see' } }), true)
  assert.equal(await canSeeImages(dsh, { model: {} }), null, '没配模型 → 不知道')
})

test('后台单独选的视觉模型读取宿主元数据', async () => {
  clearVisionCache()
  const dsh = stub(async (_provider, id) => ({
    inputModalities: id === 'caption' ? ['text', 'image'] : ['text'],
  }))
  assert.equal(
    await canSeeImages(
      dsh,
      { model: { provider: 'p', model: 'chat' } },
      { provider: 'p', model: 'caption' },
    ),
    true,
  )
})

const OWNER = '10000001'
const BOT = '20000002'
let mock, fake, api
before(async () => {
  const dataDir = tempV2Dir(join(tmpdir(), 'aurabot-vision-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, '..', 'ws')
  const { startMockOneBot } = await import('../helpers/mock-onebot.js')
  const { createFakeDsh } = await import('../helpers/fake-dsh.js')
  mock = await startMockOneBot({ selfId: BOT })
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      setupDone: true,
      owners: [{ platform: 'qq', botId: 'adapter-onebot', userId: OWNER }],
      model: { provider: 'p', model: 'blind' },
      modules: { 'adapter-onebot': { enabled: true, instanceBotIds: ['adapter-onebot'] } },
      ext: { 'adapter-onebot': { selfId: BOT, wsUrl: mock.wsUrl, wsToken: mock.token } },
    }),
  )
  fake = createFakeDsh({ brain: async () => '<message>我看见啦</message>' })
  fake.ctx.llm.resolveModelInfo = async (_provider, model) => ({
    inputModalities: model === 'see' ? ['text', 'image'] : ['text'],
  })
  const host = await import('../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
  await fake.call('/bots/reconnect', { instance: 'adapter-onebot' })
  assert.ok(mock.connected(), '测试 OneBot 已连接')
})
after(async () => {
  try {
    await fake?.dispose()
  } finally {
    await mock?.close()
  }
})

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='
let sequence = 0
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sendImage = async () => {
  const marker = `请查看第${++sequence}张图。`
  const previous = fake.turns.length
  mock.push({
    post_type: 'message',
    message_type: 'private',
    sub_type: 'friend',
    self_id: Number(BOT),
    user_id: Number(OWNER),
    time: Math.floor(Date.now() / 1000),
    message_id: Math.floor(Math.random() * 1e6),
    message: [
      { type: 'image', data: { sub_type: 0, file: 'base64://' + PNG } },
      { type: 'text', data: { text: marker } },
    ],
    sender: { user_id: Number(OWNER), nickname: '主人' },
  })
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    const turn = fake.turns.slice(previous).find((item) => item.userText?.includes(marker))
    if (turn) return turn
    await wait(100)
  }
  assert.fail(`当前回合未收到测试消息：${marker}`)
}

test('聊天模型直接得到图片，旧的视觉开关不改写发言', async () => {
  const turn = await sendImage()
  assert.equal(turn.images, 1)
})

test('模型支持看图：图片照常交给她', async () => {
  api.setConfig({ ...api.getConfig(), model: { provider: 'p', model: 'see', reasoningEffort: '' } })
  clearVisionCache()
  const turn = await sendImage()
  assert.equal(turn.images, 1, '支持看图就该拿到图')
})

test('旧配置关闭接收图片也会将图片交给回合', async () => {
  api.setConfig({ ...api.getConfig(), media: { receiveImages: false } })
  const turn = await sendImage()
  assert.equal(turn.images, 1)
})
