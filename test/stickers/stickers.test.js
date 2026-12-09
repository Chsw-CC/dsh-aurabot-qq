import { fromOneBot, toOneBot } from '../../packages/adapters/qq/onebot-v11/src/element.ts'
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let createStickerStore
let rulesText
let normalize

before(async () => {
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-stickers-'))
  ;({ createStickerStore } = await import('../../packages/modules/stickers/store.ts'))
  ;({ rulesText } = await import('../../src/persona/personas.ts'))
  ;({ normalize } = await import('../../src/core/config/index.ts'))
})

function gif(seed) {
  const head = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 120, 0, 120, 0, 0, 0, 0])
  const frame = Buffer.from([0x21, 0xf9, 4, 0, 10, 0, 0, 0])
  return Buffer.concat([head, frame, frame, Buffer.from([seed, 0x3b]), Buffer.alloc(40, seed)])
}

const log = { info() {}, warn() {}, debug() {} }

test('#31 关掉表情包：提示词里不再教她写 <sticker:…>', () => {
  const on = rulesText('private', normalize({ owners: [{ platform: 'qq', userId: '10001' }] }))
  assert.match(on, /<sticker name="标签"\/>/)
  const off = rulesText(
    'private',
    normalize({ owners: [{ platform: 'qq', userId: '10001' }], stickers: { enabled: false } }),
  )
  assert.doesNotMatch(off, /<sticker\b/)
  const moduleOff = rulesText(
    'private',
    normalize({ owners: [{ platform: 'qq', userId: '10001' }] }),
    { off: new Set(['stickers']) },
  )
  assert.doesNotMatch(moduleOff, /<sticker\b/)
})

test('#31 商城表情：收进来记住 emoji_id / 包 id / key，发出去按商城表情原样发；普通表情照旧按图片发', async () => {
  const cfg = normalize({ stickers: { caption: false } })
  const store = createStickerStore({
    dsh: {},
    getConfig: () => cfg,
    onebot: { call: async () => ({}) },
    log,
  })
  const market = {
    type: 'image',
    data: {
      url: 'base64://' + gif(1).toString('base64'),
      summary: '[开心]',
      sub_type: 0,
      emoji_id: 'abcdef0123456789abcdef0123456789',
      emoji_package_id: 23456,
      key: 'k3y',
    },
  }
  const r = await store.collect(fromOneBot([market])[0], 'group:1#qq/adapter-onebot')
  assert.equal(r.ok, true, r.reason)
  const item = store.library().items.find((i) => i.metadata['qq:emoji'])
  const el = store.elementFor({ ...item, name: '开心' })
  assert.equal(el.attrs.sticker, true)
  assert.match(el.attrs.url, /^data:image\/gif;base64,/)
  const [seg] = toOneBot(el)
  assert.deepEqual(seg, {
    type: 'image',
    data: {
      emoji_id: 'abcdef0123456789abcdef0123456789',
      emoji_package_id: 23456,
      key: 'k3y',
      summary: '[开心]',
    },
  })

  const plain = {
    type: 'image',
    data: { url: 'base64://' + gif(2).toString('base64'), sub_type: 1 },
  }
  assert.equal((await store.collect(fromOneBot([plain])[0], 'group:1#qq/adapter-onebot')).ok, true)
  const p = store.library().items.find((i) => !i.metadata['qq:emoji'])
  const [ps] = toOneBot(store.elementFor(p))
  assert.equal(ps.data.sub_type, 1)
  assert.match(ps.data.file, /^base64:\/\/R0lGOD/, '动图原样发（GIF 字节不改）')
})

test('#31 面板改名字 / 标签：去掉 #、去重、最多 5 个，名字最多 12 字', async () => {
  const cfg = normalize({ stickers: { caption: false } })
  const store = createStickerStore({
    dsh: {},
    getConfig: () => cfg,
    onebot: { call: async () => ({}) },
    log,
  })
  await store.collect(
    { type: 'image', attrs: { url: 'base64://' + gif(3).toString('base64'), sticker: true } },
    'private:1#qq/adapter-onebot',
  )
  const md5 = store.library().items[0].md5
  const r = store.rename(md5, '  一个特别特别长的表情名字超过十二个字  ', [
    '#开心',
    '开心',
    '卖萌',
    '',
    '一二三四五六七八九',
    'a',
    'b',
    'c',
  ])
  assert.equal(r.ok, true)
  assert.equal(r.item.name, '一个特别特别长的表情名字')
  assert.deepEqual(r.item.tags, ['开心', '卖萌', '一二三四五六七八', 'a', 'b'])
  assert.equal(store.rename('nope', 'x').ok, false)
})
