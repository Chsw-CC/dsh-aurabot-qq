import { mockStickerSource } from '../helpers/sticker-source.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-addsticker-'))

const freshDir = () => {
  process.env.AURABOT_DATA_DIR = mkdtempSync(join(tmpdir(), 'aurabot-addsticker-'))
}

const { createStickerStore } = await import('../../packages/modules/stickers/store.ts')
const { normalize } = await import('../../src/core/config/index.ts')

function fakePng(salt = 0) {
  const b = Buffer.alloc(80)
  b[0] = 0x89
  b[1] = 0x50
  b[2] = 0x4e
  b[3] = 0x47
  b.writeUInt32BE(240, 16)
  b.writeUInt32BE(240, 20)
  b[40] = salt
  return b
}

function makeStore() {
  freshDir()
  const calls = []
  const cfg = normalize({
    enabled: true,
    owners: [{ platform: 'qq', userId: '10000001' }],
    stickers: { enabled: true, caption: false },
  })
  const onebot = {
    call: async (a, p) => {
      calls.push({ a, p })
      return a === 'add_custom_face' ? { emoji_id: 'e1' } : {}
    },
  }
  const store = createStickerStore({
    dsh: null,
    getConfig: () => cfg,
    source: mockStickerSource(onebot),
    log: { info() {}, warn() {}, debug() {} },
  })
  return { store, calls }
}

test('#784 自动补图跳过已丢失的图片文件和标注为不随机的表情', async () => {
  const { store } = makeStore()
  const lost = await store.addFromBuffer(fakePng(1), { name: '开心', tags: ['开心'] })
  const other = await store.addFromBuffer(fakePng(2), { name: '招手', tags: ['招手'] })
  await store.addFromBuffer(fakePng(3), { name: '保留', tags: ['不随机'] })
  assert.equal(store.pickForReply('开心').md5, lost.item.md5)
  unlinkSync(store.stickerPath(lost.item))
  assert.equal(store.pickForReply('开心').md5, other.item.md5)
  unlinkSync(store.stickerPath(other.item))
  assert.equal(store.pickForReply('开心'), null)
})

test('第一次收：正常入库，不带 existed', async () => {
  const { store } = makeStore()
  const r = await store.addFromBuffer(fakePng(1), { name: '新表情', tags: ['开心'], from: 'tool' })
  assert.equal(r.ok, true)
  assert.equal(Boolean(r.existed), false)
  assert.equal(store.library().items.length, 1)
  assert.equal(store.library().items[0].name, '新表情')
})

test('重复收同一张：existed=true，且不重复入库', async () => {
  const { store } = makeStore()
  const buf = fakePng(2)
  await store.addFromBuffer(buf, { name: '第一张', tags: ['开心'], from: 'tool' })
  const r = await store.addFromBuffer(buf, { name: '第一张', tags: ['开心'], from: 'tool' })
  assert.equal(r.ok, true)
  assert.equal(r.existed, true)
  assert.equal(store.library().items.length, 1, '库里还是一张')
  assert.equal(r.item.name, '第一张', '提示里能拿到名字')
})

test('重复收但这次给了名字/标签：把缺的补上，不算白跑', async () => {
  const { store } = makeStore()
  const buf = fakePng(3)

  await store.addFromBuffer(buf, { from: 'private:1#qq/adapter-onebot' })
  assert.equal(store.library().items[0].name, '')

  const r = await store.addFromBuffer(buf, {
    name: '委屈巴巴',
    tags: ['委屈', '卖萌'],
    from: 'tool',
  })
  assert.equal(r.existed, true)
  assert.equal(r.touched, true, '应该标记补过了')
  const it = store.library().items[0]
  assert.equal(it.name, '委屈巴巴', '名字补上了')
  assert.deepEqual(it.tags, ['委屈', '卖萌'], '标签补上了')
})

test('重复收、库里已经有名字：不覆盖人家已有的名字', async () => {
  const { store } = makeStore()
  const buf = fakePng(4)
  await store.addFromBuffer(buf, { name: '原来的名字', tags: ['开心'], from: 'tool' })
  const r = await store.addFromBuffer(buf, { name: '新名字', tags: ['委屈'], from: 'tool' })
  assert.equal(r.existed, true)
  assert.equal(r.touched, false, '没什么可补的')
  assert.equal(store.library().items[0].name, '原来的名字')
  assert.deepEqual(store.library().items[0].tags, ['开心'])
})

test('并发收藏复用同一条记录，卸载后的同步回执不会覆盖新备注', async () => {
  freshDir()
  const sync = Promise.withResolvers()
  let adds = 0
  const source = mockStickerSource({
    call: async () => {
      adds++
      return sync.promise
    },
  })
  const config = normalize({ stickers: { caption: false } })
  const store = createStickerStore({
    dsh: null,
    getConfig: () => config,
    source,
    log: { debug() {}, warn() {}, info() {} },
  })
  const first = store.addFromBuffer(fakePng(7))
  const duplicate = await store.addFromBuffer(fakePng(7), { name: '晚安' })
  assert.equal(duplicate.existed, true)
  assert.equal(adds, 1)
  store.dispose()
  sync.resolve({ emoji_id: 'stale' })
  await first
  const rows = store.library().items
  assert.equal(rows.length, 1)
  assert.equal(rows[0].emojiId, '')
  assert.equal(rows[0].name, '晚安')
})
