import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'
import { dataDir } from '../../src/core/store/index.ts'
import {
  parsePersonaFrontMatter,
  serializePersonaFrontMatter,
  parseImportedPersonaMarkdown,
} from '../../src/persona/frontmatter.ts'
import {
  listPersonas,
  readPersona,
  savePersona,
  deletePersona,
  aurabotSystemPrompt,
} from '../../src/persona/personas.ts'
import {
  readLook,
  githubRawImageUrl,
  importReferenceImages,
} from '../../src/persona/persona-look.ts'
import { registerPersonaRoutes } from '../../packages/app/panel/agent/personas.ts'
import { createCommunity } from '../../src/core/module/market/community.ts'
import { apply as applyPersonaModule } from '../../packages/modules/persona/index.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
)
const PNG_2 = Buffer.concat([PNG, Buffer.from([1, 2, 3])])

test('#90 & #92: 独立文件夹人格存储、内置三套完整人设与自动播种人设图，系统协议独立于人设', () => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-persona-folder-'))
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  try {
    const list = listPersonas()
    const ids = list.map((p) => p.id).sort()
    assert.ok(ids.includes('dafeiyu'), '应包含内置大肥鱼')
    assert.ok(ids.includes('xiaohui'), '应包含内置小绘精灵')
    assert.ok(ids.includes('alice'), '应包含内置天童爱丽丝')
    assert.ok(existsSync(dataDir('personas', 'dafeiyu', 'dafeiyu.md')))
    assert.ok(existsSync(dataDir('personas', 'xiaohui', 'xiaohui.md')))
    assert.ok(existsSync(dataDir('personas', 'alice', 'alice.md')))
    const dafeiyuLook = readLook('dafeiyu')
    assert.equal(dafeiyuLook.images.length, 2, '大肥鱼内置两张人设图应自动注册')
    for (const id of ['dafeiyu', 'xiaohui', 'alice']) {
      const card = readPersona(id)
      assert.ok(card.body.length > 2000, `${id} 应为完整版人设`)
      assert.doesNotMatch(
        card.body,
        /\b(?:qq_save_sticker|aura-tool-[a-z_]+|send_message|web_search)\b/,
        `${id} 不应写死内部工具名`,
      )
      assert.doesNotMatch(
        card.body,
        /<(?:voice|message|sticker|quote|at)\b/i,
        `${id} 不应包含平台 XML 协议标签`,
      )
      assert.doesNotMatch(card.body, /\|\|\|/, `${id} 不应包含旧分条标记`)
    }
    const sys = aurabotSystemPrompt()
    assert.match(sys, /<message>/)
    assert.match(sys, /<voice>/)
    assert.match(sys, /<message forward>/)
    assert.match(sys, /<quote id=/)
    assert.match(sys, /<file src=/)
    assert.match(sys, /\[沉默\]/)
    savePersona('temp-folder', { name: '临时', body: '临时正文' })
    assert.ok(existsSync(dataDir('personas', 'temp-folder', 'temp-folder.md')))
    deletePersona('temp-folder')
    assert.equal(existsSync(dataDir('personas', 'temp-folder')), false)
  } finally {
    if (prev === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = prev
    cleanupDir(root)
  }
})

test('#91: referenceImages Front Matter 解析、序列化与导入自动下载人设图', async () => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-persona-refs-'))
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  try {
    const url1 =
      'https://github.com/aureth-labs/dsh-aurabot-qq-v2/blob/beta/data/personas/dafeiyu/deepseek.webp'
    const url2 = 'https://example.com/char/portrait.png'
    const md = serializePersonaFrontMatter({
      id: 'refcard',
      name: '测试人设',
      description: '带人设图',
      tags: ['测试'],
      wakeWords: ['测试君'],
      interests: ['游戏'],
      referenceImages: [url1, url2],
      body: '你是测试人设。',
    })
    assert.match(
      md,
      /referenceImages: \["https:\/\/github\.com\/.*deepseek\.webp", "https:\/\/example\.com\/char\/portrait\.png"\]/,
    )
    const parsed = parsePersonaFrontMatter('refcard', md)
    assert.deepEqual(parsed.referenceImages, [url1, url2])
    const imported = parseImportedPersonaMarkdown('refcard.md', md)
    assert.equal(imported.ok, true)
    if (imported.ok) assert.deepEqual(imported.referenceImages, [url1, url2])

    assert.equal(
      githubRawImageUrl(url1),
      'https://raw.githubusercontent.com/aureth-labs/dsh-aurabot-qq-v2/beta/data/personas/dafeiyu/deepseek.webp',
    )

    savePersona('refcard', {
      name: '测试人设',
      referenceImages: [url1, url2],
      body: '你是测试人设。',
    })
    const requested = []
    const result = await importReferenceImages(
      'refcard',
      [url1, url2, 'https://example.com/broken.png'],
      {
        mirrors: { proxyEnabled: false },
        fetcher: async (u) => {
          requested.push(String(u))
          if (String(u).includes('deepseek.webp')) return new Response(PNG)
          if (String(u).includes('portrait.png')) return new Response(PNG_2)
          return new Response('not found', { status: 404 })
        },
      },
    )
    assert.equal(result.imported, 2)
    assert.equal(result.failed.length, 1)
    assert.equal(result.look.images.length, 2)
    assert.ok(requested.some((u) => u.startsWith('https://raw.githubusercontent.com/')))

    const second = await importReferenceImages('refcard', [url1], {
      mirrors: { proxyEnabled: false },
      fetcher: async () => new Response(PNG),
    })
    assert.equal(second.imported, 0)
    assert.equal(second.skipped, 1)
    assert.equal(second.look.images.length, 2)

    const sha256 = createHash('sha256').update(md).digest('hex')
    const rawUrl =
      'https://raw.githubusercontent.com/tester/cards/' + 'b'.repeat(40) + '/refcard.md'
    const card = {
      id: 'market-ref',
      name: '市场测试',
      sha256,
      size: Buffer.byteLength(md),
      source: 'https://github.com/tester/cards/blob/main/refcard.md',
      rawUrl,
      referenceImages: [url1],
    }
    const registryUrl = 'https://example.org/market.json'
    let cfg = { persona: { current: 'dafeiyu' }, github: { proxyEnabled: false } }
    const community = createCommunity({
      registryUrl,
      getConfig: () => cfg,
      httpTransport: () => ({
        mirrors: { proxyEnabled: false },
        fetcher: async (u) => {
          if (String(u) === registryUrl) {
            return Response.json({
              schema: 2,
              generatedAt: '2026-12-08T08:00:00.000Z',
              entries: [],
              personas: [card],
            })
          }
          if (String(u) === rawUrl) return new Response(md)
          if (String(u).includes('deepseek.webp')) return new Response(PNG)
          if (String(u).includes('portrait.png')) return new Response(PNG_2)
          return new Response('', { status: 404 })
        },
      }),
    })
    const routes = new Map()
    registerPersonaRoutes({
      http: {
        route: (path, fn) => routes.set(path, fn),
        query: (req) => req,
        readBody: (req) => req,
      },
      community,
      bridge: { refresh() {} },
      hub: { busy: () => false },
      log: { info() {}, warn() {} },
      getConfig: () => cfg,
      setConfig: (next) => {
        cfg = next
      },
    })
    const installRes = await routes.get('/persona/market/install')({ method: 'POST', ...card })
    assert.equal(installRes.ok, true)
    assert.equal(installRes.lookImport.imported, 2)
    assert.equal(readLook('market-ref').images.length, 2)
  } finally {
    if (prev === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = prev
    cleanupDir(root)
  }
})

test('#93: 人格插件提供 aura-tool-persona_edit_interests 允许模型编辑感兴趣的话题', async () => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-persona-tool-'))
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  try {
    savePersona('tester', { name: '小测', interests: ['猫', '游戏'], body: '你是小测。' })
    let registeredFactory = null
    let registeredNames = null
    applyPersonaModule({
      root: { config: { persona: { current: 'tester', bindings: [] } } },
      provide() {},
      tool(factory, names) {
        registeredFactory = factory
        registeredNames = names
      },
    })
    assert.deepEqual(registeredNames, ['persona_edit_interests'])
    const tools = registeredFactory({
      target: { type: 'group', platform: 'qq', botId: 'b1', id: 'g1' },
    })
    assert.equal(tools.length, 1)
    assert.equal(tools[0].name, 'aura-tool-persona_edit_interests')
    const got = await tools[0].execute({ action: 'get' })
    assert.deepEqual(got.interests, ['猫', '游戏'])
    const added = await tools[0].execute({ action: 'add', topics: ['奶茶', '猫', '摄影'] })
    assert.equal(added.ok, true)
    assert.equal(added.changed, true)
    assert.deepEqual(added.interests, ['猫', '游戏', '奶茶', '摄影'])
    assert.deepEqual(readPersona('tester').interests, ['猫', '游戏', '奶茶', '摄影'])
    const removed = await tools[0].execute({ action: 'remove', topics: ['游戏'] })
    assert.deepEqual(removed.interests, ['猫', '奶茶', '摄影'])
    const replaced = await tools[0].execute({ action: 'set', topics: ['动漫', '音乐'] })
    assert.deepEqual(replaced.interests, ['动漫', '音乐'])
    assert.deepEqual(readPersona('tester').interests, ['动漫', '音乐'])
  } finally {
    if (prev === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = prev
    cleanupDir(root)
  }
})

test('#94: 插件详情页顺序统一为 名称 → 开关 → 全部提示语(含指令/工具) → 插件说明 → 配置项', () => {
  const src = readFileSync(join(process.cwd(), 'client', 'shell', 'Panel.tsx'), 'utf8')
  const headingIdx = src.indexOf('<div className="ab-view-heading">')
  const capIdx = src.indexOf('<div className="ab-capabilities">')
  const disabledIdx = src.indexOf('插件已停用。配置可以先保存，启用后生效。')
  const failIdx = src.indexOf('{topStartupFailure}')
  const usageIdx = src.indexOf('<PluginUsage usage={(pageMod || newAdapter).usage} />')
  const scopeIdx = src.indexOf('<AdapterScopeStrip')
  const viewIdx = src.indexOf('<PageView')
  assert.ok(headingIdx > 0 && capIdx > headingIdx, '已注册指令/工具应紧随插件标题与开关之后')
  assert.ok(disabledIdx > headingIdx && disabledIdx < usageIdx, '插件停用提示应在插件说明上方')
  assert.ok(failIdx > headingIdx && failIdx < usageIdx, '启动失败提示应在插件说明上方')
  assert.ok(capIdx < usageIdx, '已注册指令与已提供工具必须在插件说明上方')
  assert.ok(usageIdx < scopeIdx && scopeIdx < viewIdx, '插件说明应紧贴配置项上方')
})
