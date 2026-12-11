import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dataDir } from '../../src/core/store/index.ts'
import {
  aurabotSystemPrompt,
  composePersonaBody,
  currentPersonaText,
  readPersona,
  readPersonaSupplement,
  savePersona,
  savePersonaSupplement,
} from '../../src/persona/personas.ts'
import { currentTimeLine } from '../../src/chat/reply/context/time-context.ts'
import {
  formatLocalClockAnchor,
  formatLocalDateTime,
  formatLocalTimestamp,
} from '../../src/core/support/time/local-clock.ts'
import { apply as applyPersona } from '../../packages/modules/persona/index.ts'
import { apply as applyGallery, personaGalleryDir } from '../../packages/modules/gallery/index.ts'
import { createGalleryStore, sanitizeCategory } from '../../packages/modules/gallery/store.ts'
import { BUILTINS } from '../../packages/index.ts'
import { isStickerSegment } from '../../packages/adapters/qq/onebot-v11/src/message/parse.ts'
import { stickerSource } from '../../packages/adapters/qq/onebot-v11/src/stickers.ts'
import { createNudge } from '../../packages/modules/purpose/impl/module/nudge.ts'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

const PNG_1X1_ALT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

function makeBaseDir() {
  const prev = process.env.AURABOT_DATA_DIR
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-psgt-'))
  process.env.AURABOT_DATA_DIR = dir
  return {
    dir,
    cleanup() {
      if (prev === undefined) delete process.env.AURABOT_DATA_DIR
      else process.env.AURABOT_DATA_DIR = prev
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('OneBot parses NTQQ emoji-recv and [动画表情] as sticker and reads local file:// bytes', async () => {
  const { dir, cleanup } = makeBaseDir()
  try {
    const imgFile = join(dir, 'sample-sticker.png')
    writeFileSync(imgFile, PNG_1X1)
    const fileUri = pathToFileURL(imgFile).href
    assert.equal(
      isStickerSegment({
        type: 'image',
        data: {
          url: 'file://D:\\Document\\Tencent Files\\123\\nt_qq\\nt_data\\Emoji\\emoji-recv\\2026-12\\Ori\\abc.jpg',
          summary: '[动画表情]',
        },
      }),
      true,
    )

    const source = stickerSource({
      verified: true,
      login: 1,
      bot: { selfId: '10001', status: 'online' },
      client: {
        call: async (action) => {
          if (action === 'fetch_custom_face') return [{ file: fileUri }]
          return []
        },
      },
    }).capture()
    const list = await source.list(10)
    assert.deepEqual(list, [fileUri])
    const bytes = await source.read({ type: 'sticker', attrs: { url: fileUri } }, 1024 * 1024)
    assert.equal(Buffer.compare(bytes, PNG_1X1), 0)
  } finally {
    cleanup()
  }
})

test('Local clock helpers and system prompt enforce canonical local time without UTC drift', () => {
  const d = new Date(2026, 11, 11, 8, 16, 0)
  const dt = formatLocalDateTime(d)
  assert.equal(dt, '2026-12-11 08:16')
  const ts = formatLocalTimestamp(d)
  assert.match(ts, /^2026-12-11 08:16:00 \(UTC[+-]\d{2}:\d{2}\)$/)
  const anchor = formatLocalClockAnchor(d)
  assert.match(
    anchor,
    /^<clock local="2026-12-11 08:16" weekday=".*" period="上午" tz="UTC[+-]\d{2}:\d{2}"\/>$/,
  )
  assert.match(
    currentTimeLine(d),
    /^【当前本机时间】2026-12-11 .* 上午 08:16（UTC[+-]\d{2}:\d{2}）/,
  )
  assert.match(aurabotSystemPrompt(), /唯一以【当前本机时间】与消息上的 time 属性为准/)
})

test('Purpose nudge skips double-tapping an unanswered recent proactive opener', async () => {
  const { dir, cleanup } = makeBaseDir()
  let sent = 0
  try {
    const now = new Date(2026, 11, 11, 8, 17, 0).getTime()
    const sentAt = now - 17 * 60_000
    const { maybeNudge } = createNudge({
      channel: {
        recent: () => [
          { role: 'user', at: sentAt - 3 * 60 * 60_000, text: '晚安' },
          { role: 'assistant', at: sentAt + 2000, text: '早上好呀，起来了没？' },
        ],
        busy: () => false,
        send: async () => {
          sent++
          return true
        },
      },
      nudgeFile: () => join(dir, 'nudge.json'),
      recentInbound: () => [],
      hub: { lastBotToOwner: null, lastOwnerChatAt: 0 },
      log: { info() {}, warn() {} },
    })
    const result = await maybeNudge(
      { enabled: true, speakUp: { enabled: true }, ownerName: '小学' },
      { nudge: true, dailyMax: 5, quietHours: [] },
      { lastSentAt: sentAt, countToday: 1 },
      now,
    )
    assert.equal(result, false)
    assert.equal(sent, 0)
  } finally {
    cleanup()
  }
})

test('Persona supplement stores separately, appends below body, and enforces authority >= 5 for writes', async () => {
  const { cleanup } = makeBaseDir()
  try {
    savePersona('tester', { name: '测试角色', body: '主设定正文。' })
    const cardBefore = readPersona('tester')
    assert.equal(cardBefore?.supplement, '')

    savePersonaSupplement('tester', '遇到群友女装照就悄悄存进图库。')
    const cardAfter = readPersona('tester')
    assert.equal(cardAfter?.body, '主设定正文。')
    assert.equal(cardAfter?.supplement, '遇到群友女装照就悄悄存进图库。')
    assert.equal(
      composePersonaBody(cardAfter),
      '主设定正文。\n\n## 人格补全\n遇到群友女装照就悄悄存进图库。',
    )
    assert.match(
      currentPersonaText('tester'),
      /主设定正文。\n\n## 人格补全\n遇到群友女装照就悄悄存进图库。/,
    )

    const registered = []
    let service = null
    const ctx = {
      root: { config: { persona: { current: 'tester' }, local: {} } },
      reminder: { add() {} },
      tool(factory) {
        registered.push(factory)
      },
      provide(_name, svc) {
        service = svc
      },
    }
    applyPersona(ctx)
    assert.match(service.current().body, /## 人格补全\n遇到群友女装照就悄悄存进图库。/)

    const getTools = (authority) =>
      registered[0]({
        target: { type: 'group', id: 'g1', botId: 'b1', platform: 'onebot' },
        session: { authority, userId: 'u1' },
      })

    const memberTool = getTools(1).find((t) => t.name === 'aura-tool-persona_supplement')
    const readRes = await memberTool.execute({ action: 'get' })
    assert.equal(readRes.ok, true)
    assert.equal(readRes.supplement, '遇到群友女装照就悄悄存进图库。')

    const adminTool = getTools(4).find((t) => t.name === 'aura-tool-persona_supplement')
    const deniedRes = await adminTool.execute({ action: 'append', content: '越权规则' })
    assert.equal(deniedRes.ok, false)
    assert.match(deniedRes.message, /≥ 5/)

    const ownerTool = getTools(5).find((t) => t.name === 'aura-tool-persona_supplement')
    const appendRes = await ownerTool.execute({ action: 'append', content: '看到泳装图按需发图。' })
    assert.equal(appendRes.ok, true)
    assert.equal(
      readPersonaSupplement('tester'),
      '遇到群友女装照就悄悄存进图库。\n看到泳装图按需发图。',
    )

    const rawMain = readFileSync(dataDir('personas', 'tester', 'tester.md'), 'utf8')
    assert.doesNotMatch(rawMain, /人格补全/)
    assert.doesNotMatch(rawMain, /遇到群友女装照/)

    const clearRes = await ownerTool.execute({ action: 'clear' })
    assert.equal(clearRes.ok, true)
    assert.equal(readPersonaSupplement('tester'), '')
    assert.equal(existsSync(dataDir('personas', 'tester', 'supplement.md')), false)
  } finally {
    cleanup()
  }
})

test('Gallery module is built-in, isolated per persona, supports multi-source save/send and authority >= 5 management', async () => {
  const { dir, cleanup } = makeBaseDir()
  try {
    assert.equal(
      BUILTINS.some((mod) => mod.id === 'gallery'),
      true,
    )
    assert.equal(sanitizeCategory('../坏分类/泳装图:1'), '坏分类-泳装图-1')

    const aliceDir = personaGalleryDir('alice')
    const bobDir = personaGalleryDir('bob')
    const aliceStore = createGalleryStore(aliceDir)
    const bobStore = createGalleryStore(bobDir)

    const saved1 = aliceStore.save({
      buffer: PNG_1X1,
      category: '泳装图',
      name: '海边泳装',
      tags: ['泳装', '海边'],
      note: '测试泳装图',
    })
    assert.equal(saved1.item.category, '泳装图')
    assert.equal(existsSync(saved1.absPath), true)
    assert.equal(bobStore.list().total, 0)

    mkdirSync(join(aliceDir, '群友女装照'), { recursive: true })
    writeFileSync(join(aliceDir, '群友女装照', 'manual.png'), PNG_1X1_ALT)
    const cats = aliceStore.categories()
    assert.equal(
      cats.some((c) => c.category === '群友女装照' && c.count === 1),
      true,
    )

    const localImg = join(dir, 'outside.png')
    writeFileSync(localImg, PNG_1X1_ALT)
    const localFileUrl = pathToFileURL(localImg).href
    const sentImages = []
    const registered = []
    const ctx = {
      config: { maxFileSizeMb: 10, maxItemsPerPersona: 100 },
      root: { config: { persona: { current: 'bob' } } },
      reminder: { add() {} },
      bots: {
        get: () => ({
          id: 'b1',
          platform: 'onebot',
          status: 'online',
          supports: () => true,
          readAsset: async () => null,
        }),
      },
      chat: {
        available: true,
        recentImages: () => [
          {
            messageId: 'm1',
            element: {
              type: 'image',
              attrs: { url: `data:image/png;base64,${PNG_1X1.toString('base64')}` },
            },
          },
        ],
        sendImage: async (chatId, absPath) => {
          sentImages.push({ chatId, absPath })
          return ['sent-1']
        },
      },
      tool(factory) {
        registered.push(factory)
      },
    }
    applyGallery(ctx)
    const toolsOf = (authority) =>
      registered[0]({
        chat: { chatId: 'onebot#b1/group:100', kind: 'group' },
        target: { type: 'group', id: '100', botId: 'b1', platform: 'onebot' },
        session: { authority, userId: 'u1' },
      })

    const memberTools = toolsOf(1)
    const saveRecent = await memberTools
      .find((t) => t.name === 'aura-tool-gallery_save')
      .execute({ category: '群友女装照', name: '张三女装', tags: ['女装'] })
    assert.equal(saveRecent.ok, true)
    assert.equal(saveRecent.personaId, 'bob')
    assert.equal(saveRecent.item.category, '群友女装照')

    const deniedLocal = await memberTools
      .find((t) => t.name === 'aura-tool-gallery_save')
      .execute({ category: '隐私', url: localFileUrl })
    assert.equal(deniedLocal.ok, false)
    assert.match(deniedLocal.message, /≥ 5/)

    const ownerTools = toolsOf(5)
    const allowedLocal = await ownerTools
      .find((t) => t.name === 'aura-tool-gallery_save')
      .execute({ category: '泳装图', url: localFileUrl, name: '本地导入' })
    assert.equal(allowedLocal.ok, true)

    const listRes = await memberTools
      .find((t) => t.name === 'aura-tool-gallery_list')
      .execute({ category: '群友女装照' })
    assert.equal(listRes.ok, true)
    assert.equal(listRes.matched, 1)

    const sendRes = await memberTools
      .find((t) => t.name === 'aura-tool-gallery_send')
      .execute({ category: '群友女装照', count: 1 })
    assert.equal(sendRes.ok, true)
    assert.equal(sentImages.length, 1)
    assert.equal(existsSync(sentImages[0].absPath), true)

    const deniedManage = await toolsOf(4)
      .find((t) => t.name === 'aura-tool-gallery_manage')
      .execute({ action: 'delete', id: saveRecent.item.id })
    assert.equal(deniedManage.ok, false)

    const okManage = await ownerTools
      .find((t) => t.name === 'aura-tool-gallery_manage')
      .execute({ action: 'delete', id: saveRecent.item.id })
    assert.equal(okManage.ok, true)
  } finally {
    cleanup()
  }
})
