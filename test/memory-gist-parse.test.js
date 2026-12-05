// 坏梗概（gist）修复回归：严格解析模型输出、读取旧记录时清洗，以及迁移/继承/压缩守门。
// 全部在隔离的临时目录里跑，不碰真实数据目录。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../src/core/config.js'
import {
  createMemoryStore, parseGistOutput, safeGistText, normalizeLegacyGistText, isLegacyGistShell,
} from '../src/features/memory.js'
import { sanitizeGistsInState } from '../src/features/memory-gist.js'
import { createMemoryStorage } from '../src/features/memory-store.js'
import { inheritBlocks, applyInherit } from '../src/features/memory-inherit.js'
import { readMemoryState, writeMemoryState } from './helpers/memory-state.js'

const OWNER = '10000001'
const DAY = 86400_000
const log = { info () {}, warn () {}, debug () {} }
const privateChat = (qq) => ({ kind: 'private', userId: qq, chatId: `private:${qq}` })
const rmTree = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
const sandbox = (t, prefix = 'aurabot-gist-') => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmTree(dir))
  return dir
}
/** 隔离的数据目录：AURABOT_DATA_DIR 指到临时目录，用例结束还原。 */
function isolateEnv (t, dir) {
  const previous = { data: process.env.AURABOT_DATA_DIR, home: process.env.DSH_HOME, workspace: process.env.AURABOT_WORKSPACE }
  process.env.AURABOT_DATA_DIR = dir
  process.env.DSH_HOME = join(dir, 'dsh-home')
  process.env.AURABOT_WORKSPACE = join(dir, 'workspace')
  t.after(() => {
    for (const [key, value] of [['AURABOT_DATA_DIR', previous.data], ['DSH_HOME', previous.home], ['AURABOT_WORKSPACE', previous.workspace]]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

const TRUNC_SAMPLE_1 = '{"text":"周末约朋友一起去公园散步并聊到下周安排，后来因为天色已晚大家先各自回家休息，临走前约定下周'
const TRUNC_SAMPLE_2 = '{"text":"下午先整理了书桌上的笔记和旧书，随后又去楼下便利店买了水果和牛奶准备当作明天早餐，顺便散步吹'
const LONG_NORMAL_TEXT = '今天上午先去市中心图书馆借了两本计算机系统与工程架构方面的参考书，中午在附近街角的小面馆吃了一碗热腾腾的牛肉面，下午回到工作室仔细整理完近期项目笔记并顺手完成了两道算法练习题，傍晚沿着公园湖边慢跑半小时后回到住处休息，并提前规划好了下周全部日程安排与学习计划，整体节奏显得格外充实又轻松愉快。'

const gist = (id, text, extra = {}) => ({
  id, kind: 'gist', source: 'gist', chatId: `private:${OWNER}`, about: OWNER, scope: '', level: 1, text,
  at: Date.parse('2026-11-12T08:00:00Z'), saidAt: Date.parse('2026-11-10T12:00:00Z'), importance: 0.5, origin: 'chatlog', via: ['platformA'], ...extra,
})
const badState = () => ({
  items: [],
  gists: [
    gist('trunc01', TRUNC_SAMPLE_1, { day: '2026-11-10' }),
    gist('trunc02', TRUNC_SAMPLE_2, { day: '2026-11-06', saidAt: Date.parse('2026-11-06T12:00:00Z') }),
    gist('closed01', '{"text":"他今天心情不错"}', { day: '2026-11-11' }),
    gist('trunc03', '{"text":"没有闭合的残片', { day: '2026-11-12' }),
    gist('normal01', '我记得他喜欢周末去爬山', { day: '2026-11-13' }),
  ],
})

// ---------- 单元：解析与守门 ----------
test('parseGistOutput：完整 JSON 取出正文', () => {
  assert.deepEqual(parseGistOutput('{"text":"正常内容"}'), { text: '正常内容', valid: true, truncated: false })
  assert.equal(parseGistOutput('好的，结果如下：{"text":"夹在文字里"} 完毕').text, '夹在文字里')
})

test('parseGistOutput：Markdown 代码围栏（含只有开头的残缺围栏）', () => {
  assert.equal(parseGistOutput('```json\n{"text":"围栏里的内容"}\n```').text, '围栏里的内容')
  assert.equal(parseGistOutput('```\n{"text":"无语言围栏"}\n```').text, '无语言围栏')
  const halfFenced = parseGistOutput('```json\n{"text":"没写完')
  assert.equal(halfFenced.valid, false)
  assert.equal(halfFenced.truncated, true)
})

test('parseGistOutput：截断的 {"text":" 不可入库，标记 truncated', () => {
  for (const raw of ['{"text":"没闭合', '{"text":"有一半', '{"text', '{', '{"text":"带转义\\"但没收尾', TRUNC_SAMPLE_1]) {
    const r = parseGistOutput(raw)
    assert.equal(r.valid, false, raw)
    assert.equal(r.truncated, true, raw)
    assert.equal(r.text, '', raw)
  }
})

test('parseGistOutput：纯文本原样接受（压缩空白、截到 120 字）', () => {
  assert.deepEqual(parseGistOutput('  对方做事\n 很细心  '), { text: '对方做事 很细心', valid: true, truncated: false })
  assert.equal(parseGistOutput('字'.repeat(300)).text.length, 120)
  assert.equal(parseGistOutput('字'.repeat(300), { max: Infinity }).text.length, 300)
})

test('parseGistOutput：正文含双引号和转义时正确解码', () => {
  assert.equal(parseGistOutput('{"text":"他说\\"好的\\"然后走了"}').text, '他说"好的"然后走了')
  assert.equal(parseGistOutput('{"text":"第一行\\n第二行"}').text, '第一行 第二行')
  assert.equal(parseGistOutput('{"text":"路径 C:\\\\temp"}').text, '路径 C:\\temp')
  // 对象没收尾但 text 字符串闭合：只丢了右花括号，正文可信
  assert.equal(parseGistOutput('{"text":"只丢了花括号"').text, '只丢了花括号')
})

test('parseGistOutput：空对象、没有 text、text 为空、数组都拒绝（且不算截断）', () => {
  for (const raw of ['{}', '{"other":"x"}', '{"text":""}', '{"text":"   "}', '{"text":123}', '[]', '', '   ']) {
    const r = parseGistOutput(raw)
    assert.equal(r.valid, false, JSON.stringify(raw))
    assert.equal(r.truncated, false, JSON.stringify(raw))
  }
})

test('safeGistText：拒绝空文本与旧外壳，普通文本放行', () => {
  for (const bad of ['', '   ', '{"text":"完整也不行"}', TRUNC_SAMPLE_1, '{\\"text\\":\\"转义外壳', '```json\n{"text":"x"}', '{"other":1}', '[{"a":1}]', '"text":"残片"']) {
    assert.equal(safeGistText(bad), false, bad)
  }
  for (const good of ['我记得他喜欢爬山', '[图片] 他发了一张照片', LONG_NORMAL_TEXT, '他说"好"然后走了']) {
    assert.equal(safeGistText(good), true, good)
  }
  assert.equal(isLegacyGistShell(TRUNC_SAMPLE_2), true)
  assert.equal(isLegacyGistShell(LONG_NORMAL_TEXT), false)
})

test('safeGistText：安全取舍边界（文中含 {"text": 或以 { 开头保守拦截，普通含引号/花括号文本放行）', () => {
  // 有意的安全取舍：正常记忆若直接包含 {"text":... 示例或以 { 开头，会被保守拒收以防止漏网外壳入库
  assert.equal(safeGistText('正常文本包含 {"text":"示例"}'), false)
  assert.equal(isLegacyGistShell('正常文本包含 {"text":"示例"}'), true)
  assert.equal(safeGistText('{开头普通文本}'), false)
  assert.equal(isLegacyGistShell('{开头普通文本}'), true)
  // 普通文本中的中文/英文引号或句中花括号仍正常放行
  assert.equal(safeGistText('他说"好"，还提到了集合 {a, b}'), true)
  assert.equal(safeGistText('[图片] 他发了一张照片'), true)
})

test('normalizeLegacyGistText：截断旧记录返回空，闭合的还原，普通文本原样（不截断）', () => {
  assert.equal(normalizeLegacyGistText(TRUNC_SAMPLE_1), '')
  assert.equal(normalizeLegacyGistText(TRUNC_SAMPLE_2), '')
  assert.equal(normalizeLegacyGistText('{"text":"可以还原"}'), '可以还原')
  assert.equal(normalizeLegacyGistText('```json\n{"text":"围栏也行"}\n```'), '围栏也行')
  assert.ok(LONG_NORMAL_TEXT.length > 120)
  assert.equal(normalizeLegacyGistText(LONG_NORMAL_TEXT), LONG_NORMAL_TEXT, '超过 120 字的正常梗概不能被截断')
  assert.equal(normalizeLegacyGistText(undefined), '')
})

test('sanitizeGistsInState：还原得出的修正，还原不了的丢弃，不改入参，无需改动时返回原对象', () => {
  const state = badState()
  const before = structuredClone(state)
  const out = sanitizeGistsInState(state)
  assert.deepEqual(state, before, '不改传入的对象')
  assert.deepEqual(out.gists.map((g) => [g.id, g.text]), [['closed01', '他今天心情不错'], ['normal01', '我记得他喜欢周末去爬山']])
  const clean = { items: [], gists: [gist('ok', '正常')] }
  assert.equal(sanitizeGistsInState(clean), clean)
  assert.equal(sanitizeGistsInState(null), null)
  assert.deepEqual(sanitizeGistsInState({ items: [] }), { items: [] })
})

// ---------- 旧 JSON 迁移 / 继承：不重新写入坏外壳 ----------
test('旧 memories.json 迁移进 SQLite：坏外壳不再写入', (t) => {
  const dir = sandbox(t)
  writeFileSync(join(dir, 'memories.json'), JSON.stringify(badState()))
  const storage = createMemoryStorage({ directory: () => dir, log })
  try {
    const loaded = storage.load()
    assert.equal(storage.status().backend, 'sqlite')
    assert.deepEqual(loaded.gists.map((g) => g.id), ['closed01', 'normal01'])
    assert.equal(loaded.gists[0].text, '他今天心情不错')
  } finally { storage.close() }
  assert.ok(!readFileSync(join(dir, 'memory.sqlite')).includes(Buffer.from('{"text":"没有闭合')), '库文件里不该有坏外壳')
})

test('记忆继承：旧梗概的坏外壳不继承，导入也守门', () => {
  const blocks = inheritBlocks(badState())
  const gistBlock = blocks.find((b) => b.kind === 'gist')
  assert.deepEqual(gistBlock.records.map((r) => [r.id, r.text]), [['g:closed01', '他今天心情不错'], ['g:normal01', '我记得他喜欢周末去爬山']])
  const source = badState()
  const picks = [
    { id: 'g:trunc01', text: TRUNC_SAMPLE_1 }, // 模型/用户把坏外壳原样勾选也不行
    { id: 'g:normal01', text: '我记得他喜欢周末去爬山' },
  ]
  const { state, added } = applyInherit({ items: [] }, source, picks, { from: '旧人格', same: (a, b) => a === b })
  assert.equal(added, 1)
  assert.deepEqual(state.gists.map((g) => g.text), ['我记得他喜欢周末去爬山'])
})

// ---------- 读取层：即使坏记录还在库里，也不进召回 ----------
function memoryOn (dir, answer = () => '[]') {
  const cfg = normalize({ ownerQQ: OWNER, botQQ: '20000001', model: { provider: 'p', model: 'm' }, memory: { keepChatlogDays: 0, keepChatlogSet: true } })
  const calls = []
  const hub = { chatLogDays: () => [], chatLogOf: () => [], deleteChatLog: () => {}, speakersOf: () => [] }
  const dsh = { get: () => null, llm: { async *stream ({ system, messages }) {
    const text = messages[0].content[0].text
    calls.push({ system, text })
    yield { type: 'text-delta', text: await answer({ system, text, calls }) }
    yield { type: 'finish', reason: { kind: 'completed' } }
  } } }
  return { cfg, calls, mem: createMemoryStore({ dsh, getConfig: () => cfg, hub, log }) }
}

test('读取层兜底：库里还留着坏梗概时，召回/列表/时间线都不出现 JSON 外壳（重开亦同）', (t) => {
  const dir = sandbox(t)
  isolateEnv(t, dir)
  writeMemoryState(dir, badState())
  const check = () => {
    const { mem } = memoryOn(dir)
    for (const query of ['公园散步 回家休息', '书桌笔记 便利店 牛奶', '心情不错', '爬山', '没有闭合的残片']) {
      const hint = mem.recallHint(privateChat(OWNER), query) || ''
      assert.ok(!hint.includes('{"text"'), `${query} 的召回里不该有 JSON 外壳`)
    }
    assert.match(mem.recallHint(privateChat(OWNER), '心情不错'), /他今天心情不错/, '闭合的旧外壳要还原后参与召回')
    assert.deepEqual(mem.gists().map((g) => g.id).sort(), ['closed01', 'normal01'])
    assert.ok(mem.timeline().every((x) => !String(x.text || '').includes('{"text"')))
  }
  check()
  check() // 重建 store 等同重启后重读
})

// ---------- askGist：截断重试一次，仍失败不入库 ----------
const GIST_PROMPT = '只输出 JSON 对象 {"text":"一句话"}'
const staleFacts = (n = 4) => Array.from({ length: n }, (_, i) => ({
  id: `old${i}`, text: `群里第${i}次一起打球`, about: '', aboutName: '', source: 'auto', chatId: 'group:555', scope: 'group',
  importance: 0.5, tier: 4, at: Date.now() - 10 * DAY, saidAt: Date.now() - 10 * DAY,
}))

test('askGist：第一次被截断就重试一次，拿到完整 JSON 才写入梗概', async (t) => {
  const dir = sandbox(t)
  isolateEnv(t, dir)
  writeMemoryState(dir, { items: staleFacts(), gists: [] })
  let n = 0
  const { mem, calls } = memoryOn(dir, ({ system }) => (system.includes(GIST_PROMPT) ? (++n === 1 ? '{"text":"大家常一起打' : '{"text":"群里常一起打球"}') : '[]'))
  await mem.consolidate()
  assert.equal(calls.filter((c) => c.system.includes(GIST_PROMPT)).length, 2, '截断后只重试一次')
  const state = readMemoryState(dir)
  assert.deepEqual(state.gists.map((g) => g.text), ['群里常一起打球'])
  assert.ok(!state.items.some((m) => m.id.startsWith('old')), '压缩成功后旧事实才被替换')
})

test('askGist：两次都被截断就放弃，不写入残片，原记忆原样保留', async (t) => {
  const dir = sandbox(t)
  isolateEnv(t, dir)
  writeMemoryState(dir, { items: staleFacts(), gists: [] })
  const { mem, calls } = memoryOn(dir, ({ system }) => (system.includes(GIST_PROMPT) ? '{"text":"一直被截断' : '[]'))
  await mem.consolidate()
  assert.ok(calls.filter((c) => c.system.includes(GIST_PROMPT)).length >= 2)
  const state = readMemoryState(dir)
  assert.deepEqual(state.gists || [], [], '残片不能入库')
  assert.equal(state.items.filter((m) => m.id.startsWith('old')).length, 4, '压缩失败，旧事实一条不少')
})

test('askGist：非截断的无效输出（如 {}、{"text":123}、{"text":""}）直接放弃，不重试', async (t) => {
  for (const invalidOut of ['{}', '{"text":123}', '{"text":""}', '{"other":"x"}']) {
    const dir = sandbox(t)
    isolateEnv(t, dir)
    writeMemoryState(dir, { items: staleFacts(), gists: [] })
    const { mem, calls } = memoryOn(dir, ({ system }) => (system.includes(GIST_PROMPT) ? invalidOut : '[]'))
    await mem.consolidate()
    assert.equal(calls.filter((c) => c.system.includes(GIST_PROMPT)).length, 1, `非截断输出 ${JSON.stringify(invalidOut)} 不应触发重试`)
    const state = readMemoryState(dir)
    assert.deepEqual(state.gists || [], [], '无效结果不写入梗概')
    assert.equal(state.items.filter((m) => m.id.startsWith('old')).length, 4, '旧事实原样保留')
  }
})

test('二次压缩：带 JSON 外壳的旧梗概不会再喂给模型', async (t) => {
  const dir = sandbox(t)
  isolateEnv(t, dir)
  const old = Date.now() - 400 * DAY
  const aged = (id, text) => gist(id, text, { chatId: 'group:555', about: '', scope: 'group', saidAt: old, at: old, origin: undefined })
  writeMemoryState(dir, { items: [], gists: [
    aged('g1', '群里常聊游戏'), aged('g2', '群里常聊电影'), aged('g3', '群里常聊音乐'), aged('g4', '群里常聊运动'),
    aged('bad1', '{"text":"被截断的旧梗概残片不该被压缩'),
  ] })
  const { mem, calls } = memoryOn(dir, ({ system }) => (system.includes(GIST_PROMPT) ? '{"text":"这个群兴趣广泛"}' : '[]'))
  await mem.consolidate()
  const sent = calls.filter((c) => c.system.includes(GIST_PROMPT)).map((c) => c.text).join('\n')
  assert.ok(sent.includes('群里常聊'), '正常梗概要被压缩')
  assert.ok(!sent.includes('被截断的旧梗概残片'), '坏残片不能进入压缩输入')
})

test('临时目录隔离校验：测试不依赖真实数据目录', () => {
  assert.ok(!String(process.env.AURABOT_DATA_DIR || '').includes('.dsh'), '测试不应指向宿主机真实数据目录')
})
