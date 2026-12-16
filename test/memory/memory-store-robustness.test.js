import { test } from 'node:test'
import { cleanupDir } from '../helpers/cleanup.js'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../../src/core/config/index.ts'
import { createMemoryStore, COMPRESS } from '../../packages/modules/memory/engine/index.ts'
import { testDatabase } from '../helpers/database.js'
import { openBotMemories, openPersonaMemories } from '../../packages/modules/memory/engine/store/store.ts'

let Database
try {
  ;({ DatabaseSync: Database } = await import('node:sqlite'))
} catch {}
const fixture = (name) =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/memory-store/${name}.json`, import.meta.url), 'utf8'),
  )
const log = { info() {}, warn() {}, debug() {} }
const DAY = 86400_000
const BASE = 1780272000000
const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function setup(t, state, json = false) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-upgrade-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  if (state) writeFileSync(join(dir, 'memories.json'), JSON.stringify(state, null, 2))
  if (json) writeFileSync(join(dir, 'memory-json-fallback.json'), '{}')
  writeFileSync(join(dir, 'config.json'), '{}')
  t.after(() => {
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  return dir
}
function recentFixture(version) {
  const delta = Date.now() - BASE
  const shift = (value, key = '') => {
    if (typeof value === 'number' && ['at', 'lastHit', 'invalidAt', 'saidAt'].includes(key))
      return value + delta
    if (Array.isArray(value)) return value.map((v) => shift(v))
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shift(v, k)]))
    return value
  }
  return shift(fixture(version))
}
function business(storage, cfg, rows = [], answer = () => '[]') {
  const calls = []
  const today = dayKey()
  const dsh = {
    get: () => null,
    llm: {
      async *stream({ system, messages }) {
        const call = { system, text: messages[0].content[0].text }
        calls.push(call)
        yield { type: 'text-delta', text: answer(call) }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  }
  const hub = {
    chatLogDays: () => (rows.length ? [today] : []),
    chatLogOf: () => rows,
    deleteChatLog: () => {},
    speakersOf: () => [],
  }
  return { mem: createMemoryStore({ storage, dsh, getConfig: () => cfg, hub, log }), calls }
}
const compressionCalls = (calls) =>
  calls.filter((c) => c.system.includes('下面是你记得的一些具体的事'))

for (const driver of ['sqlite', 'records']) {
  test(driver + ' 按需整理先持久化预算，等待期间保留并发编辑，重启不再重复请求', async (t) => {
    const db = await testDatabase(t, driver)
    const dir = setup(t)
    const chatId = 'group:123#qq/adapter-onebot'
    const cfg = normalize({ memory: { profileOnlyAcquainted: false } })
    const rows = ['我喜欢抹茶', '周末一起喝茶', '好呀'].map((text, i) => ({
      chatId,
      text,
      uid: i === 1 ? '222' : '111',
      who: i === 1 ? '小李' : '小张',
      t: Date.now() - 1000 + i,
    }))
    const day = dayKey()
    const hub = { chatLogDays: () => [day], chatLogOf: () => rows }
    const started = Promise.withResolvers()
    const finish = Promise.withResolvers()
    let calls = 0
    const generate = async () => {
      calls++
      started.resolve()
      await finish.promise
      return JSON.stringify({
        facts: [{ text: '小张喜欢抹茶', speaker: '111', about_qq: '111' }],
        people: [{ qq: '111', style: '简短' }],
        chat: { topics: '喝茶' },
      })
    }
    const open = async () => {
      const storage = (await openBotMemories(db)).open('qq')
      const memory = createMemoryStore({
        storage,
        directory: dir,
        getConfig: () => cfg,
        hub,
        log,
        generate,
      })
      return { storage, memory, review: () => storage.run(() => memory.organizeMemory(chatId)) }
    }
    const { storage, memory, review } = await open()
    const pending = review()
    await started.promise
    assert.equal(storage.snapshot().extractBatches.count, 1)
    assert.equal((await review()).ok, false)
    await storage.run(() => memory.add({ text: '另一条手动记忆', source: 'panel' }))
    await storage.run(() => memory.saveChat(chatId, { topics: '手动修改的话题' }))
    finish.resolve()
    assert.equal((await pending).ok, true)
    const restarted = await open()
    await restarted.review()
    assert.equal(calls, 1)
    const state = restarted.storage.snapshot()
    assert.deepEqual(
      state.items.map((m) => m.text).sort(),
      ['另一条手动记忆', '小张喜欢抹茶'].sort(),
    )
    assert.equal(state.profiles['111'].style, '简短')
    assert.equal(state.chats[chatId].topics, '手动修改的话题')
  })

  test(driver + ' 人格记忆迁移、并发冲突和回滚', async (t) => {
    const db = await testDatabase(t, driver)
    const original = fixture('legacy-store')
    const dir = setup(t, original)
    const roots = [{ scope: 'persona', dir }]
    const repository = await openPersonaMemories(db, roots)
    const a = repository.open('persona'),
      b = repository.open('persona')
    const stale = Promise.withResolvers()
    const writing = a.run(async () => {
      a.save({ ...a.load(), custom: '迟到的操作' })
      await stale.promise
    })
    await b.run(() => b.save({ ...b.load(), custom: '已提交' }))
    stale.resolve()
    await assert.rejects(writing, /更新/)
    assert.deepEqual(a.load(), { ...original, custom: '已提交' })
    assert.throws(
      () =>
        a.run(() => {
          a.save({ items: [] })
          throw Error('中断')
        }),
      /中断/,
    )
    const restart = await openPersonaMemories(db, roots)
    assert.deepEqual(restart.open('persona').load(), { ...original, custom: '已提交' })
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'memories.json'))), original)
  })
}
test('旧库读取未检查点的 WAL，并保留条目顺序、空集合及自定义字段', async (t) => {
  const db = await testDatabase(t)
  const dir = setup(t)
  const legacy = new Database(join(dir, 'memory.sqlite'))
  try {
    legacy.exec(
      'PRAGMA journal_mode=WAL; PRAGMA user_version=1; CREATE TABLE items(id PRIMARY KEY,json); CREATE TABLE gists(id PRIMARY KEY,json); CREATE TABLE kv(key PRIMARY KEY,json); CREATE TABLE meta(key PRIMARY KEY,json)',
    )
    legacy
      .prepare('INSERT INTO meta VALUES(?,?)')
      .run('collections', JSON.stringify(['items', 'gists']))
    legacy.prepare('INSERT INTO meta VALUES(?,?)').run('items:order', JSON.stringify(['b', 'a']))
    for (const id of ['a', 'b'])
      legacy.prepare('INSERT INTO items VALUES(?,?)').run(id, JSON.stringify({ id }))
    legacy.prepare('INSERT INTO kv VALUES(?,?)').run('custom', JSON.stringify({ value: 4 }))
    const repo = await openPersonaMemories(db, [{ scope: '', dir }])
    assert.deepEqual(repo.open('').load(), {
      items: [{ id: 'b' }, { id: 'a' }],
      gists: [],
      custom: { value: 4 },
    })
  } finally {
    legacy.close()
  }
})
test('损坏及未来版本不覆盖旧库。带恢复标记时以旧 JSON 为准', async (t) => {
  const db = await testDatabase(t),
    dir = setup(t)
  const file = join(dir, 'memory.sqlite'),
    roots = [{ scope: '', dir }]
  const legacy = new Database(file)
  legacy.exec('PRAGMA user_version=99')
  legacy.close()
  await assert.rejects(openPersonaMemories(db, roots), /版本/)
  writeFileSync(join(dir, 'memory-json-fallback.json'), '{}')
  await assert.rejects(openPersonaMemories(db, roots), /找不到/)
  writeFileSync(join(dir, 'memories.json'), JSON.stringify({ items: [{ id: 'a' }, { id: 'a' }] }))
  await assert.rejects(openPersonaMemories(db, roots), /重复/)
  writeFileSync(join(dir, 'memories.json'), JSON.stringify({ items: [{ id: 'a' }] }))
  const restored = await openPersonaMemories(db, roots)
  assert.deepEqual(restored.open('').load(), { items: [{ id: 'a' }] })
})
for (const backend of ['json', 'sqlite']) {
  test(
    `${backend}：升级后的有效压缩每次最多两簇、每簇八条，手动/导入/core 不标过时`,
    { skip: backend === 'sqlite' && !Database },
    async (t) => {
      const state = recentFixture('legacy-store')
      const template = state.items[0]
      state.items = []

      for (let group = 0; group < 3; group++)
        for (let i = 0; i < COMPRESS.maxItems + 3; i++)
          state.items.push({
            ...template,
            id: `cluster-${group}-${i}`,
            text: `小明和朋友一起练习手作，留下了作品${i}`,
            source: ['auto', 'event', 'diary'][i % 3],
            chatId: `group:${700 + group}#qq/adapter-onebot`,
            at: Date.now() - (20 + i) * DAY,
          })
      for (const source of ['tool', 'panel', 'import'])
        state.items.push({
          ...template,
          id: source,
          source,
          text: `手动保留的${source}原文`,
          chatId: 'group:700#qq/adapter-onebot',
        })
      state.items.push({
        ...template,
        id: 'core',
        source: 'auto',
        tier: 'core',
        text: '一直保留的重要印象',
        chatId: 'group:700#qq/adapter-onebot',
      })
      state.items.push({
        ...template,
        id: 'numeric-core',
        source: 'auto',
        tier: 0,
        text: '数字永久档也一直保留',
        chatId: 'group:700#qq/adapter-onebot',
      })
      const dir = setup(t, state, backend === 'json')
      const cfg = normalize({
        owners: [{ platform: 'qq', userId: '10000001' }],
        model: { provider: 'p', model: 'm' },
        memory: { keepChatlogDays: -1 },
      })
      const db = await testDatabase(t, backend === 'json' ? 'records' : 'sqlite')
      const store = (await openPersonaMemories(db, [{ scope: '', dir }])).open('')
      const { mem, calls } = business(store, cfg, [], ({ system }) =>
        system.includes('下面是你记得的一些具体的事')
          ? '{"text":"朋友们相处融洽，常常一起练习手作"}'
          : '[]',
      )
      for (let run = 0; run < 2; run++) {
        const before = store.load()
        const previousCalls = compressionCalls(calls).length
        const result = await store.run(() => mem.consolidate({ includeToday: true }))
        assert.equal(result.ok, true, result.message)
        assert.ok(result.compressed > 0 && result.compressed <= COMPRESS.maxCallsPerRun)
        assert.ok(compressionCalls(calls).length - previousCalls <= COMPRESS.maxCallsPerRun)
        const after = store.load()
        const invalid = after.items.filter(
          (m) => m.invalidAt && !before.items.find((b) => b.id === m.id)?.invalidAt,
        )
        assert.ok(invalid.length <= COMPRESS.maxCallsPerRun * COMPRESS.maxItems)
        for (const abstract of after.items.filter((m) => m.source === 'abstract'))
          assert.ok(abstract.abstractOf.length <= COMPRESS.maxItems)
        for (const id of ['tool', 'panel', 'import', 'core', 'numeric-core'])
          assert.deepEqual(
            after.items.find((m) => m.id === id),
            state.items.find((m) => m.id === id),
          )
        assert.equal(result.forgot, 0)
      }
    },
  )
}
