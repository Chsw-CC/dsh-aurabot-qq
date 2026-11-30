// 阶段二·分级导航语音试点 回归测试（feat/panel-firstscreen）
//
// 被测：client/**/*.ts 里的阶段二改动：
//   1. TABS 新增 manage 删 asr；TAB_MODS / NAV_GROUPS / NAV_ALIAS 同步。
//   2. 旧页签迁移：aurabot.tab==='asr' → 'voice' + voice-view='listen'；navlast 里 asr 同映射；哨兵只跑一次。
//   3. VoiceTab 子视图：send=Voice、listen=Asr；send 视图不挂载 AsrStatus（ASR 请求与 5 秒轮询为 0）。
//   4. Manage 管理功能页：命令和工具标签页，工具摘要与参数结构。
//   5. 语音页「更多设置」折叠 Card：defaultOpen=false，折叠不渲染 children。
//
// 手法：persona-claim-panel.test.js 同款——vm 跑真 client.js，注入 panelTest 导出内部组件，
// 假 React 渲染组件树（函数组件会被展开成真实渲染结果）做断言；
// 迁移块直接从源码切片在沙箱里执行（测的是真代码）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientBundleText, injectExports } from '../helpers/client-bundle.js'
import { readClientSource } from '../helpers/client-source.js'
import { Script } from 'node:vm'

// 文本契约看源码，渲染跑真产物
const CLIENT = () => readClientSource()
const BUNDLE = () => clientBundleText()

// ---- 假 React：state 跨渲染保留（模拟重渲染），hook 序号每次渲染归零 ----
function makeReact() {
  let hook = 0
  const state = []
  return {
    reset() { hook = 0 },
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    createContext: value => ({ value }),
    useContext: context => context.value,
    Fragment: 'fragment',
    Component: class {},
    useState(initial) {
      const i = hook++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], (value) => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
    },
    // 真跑副作用：才能断言 AsrStatus 的请求/轮询有没有被挂载；环境缺 DOM 时吞掉（不是被测行为）
    useEffect(fn) { try { fn() } catch (e) {} },
    useRef: () => ({ current: null }),
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
  }
}

// ---- 加载 client.js，导出内部组件与常量；记录 fetch 与 localStorage ----
function loadPanel() {
  const source = BUNDLE()
  const script = new Script(
    injectExports(source, '{ panelTest: { TABS, TAB_MODS, NAV_GROUPS, NAV_ALIAS, Manage, VoiceTab, Voice, VoiceServices, VoiceServiceFields, Asr, AsrStatus, Card } }'),
    { filename: 'dist/client.js' },
  )
  const store = new Map()
  const calls = []
  let fetchReply = { ok: true }
  const intervals = []
  const React = makeReact()
  const env = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    fetch: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null })
      return { json: async () => fetchReply }
    },
    window: { __ModuleLoader__: { load(value) { env.loader = value } } },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length },
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  }
  script.runInNewContext(env)
  assert.ok(env.loader, 'client.js 没有走 ModuleLoader.load')
  const { panelTest } = env.loader.factory(() => React)
  // 展开函数组件：h(Card,…) 这类节点 type 是函数，要真调用一次才能拿到渲染结果。
  // React 语义：children 既在 rest 参数里、也在 props.children 里——组件一律从 props 解构
  // children，所以调用时要把 kids 合并进 props。照树的先序连续调用（hook 序号保持连续，
  // 与真实单次渲染 pass 一致）。
  const expand = (node, depth = 0) => {
    if (node == null || typeof node !== 'object' || depth > 32) return node
    if (Array.isArray(node)) return node.map((n) => expand(n, depth))
    if (typeof node.type === 'function') {
      const kids = [].concat(node.children ?? []).filter((c) => c !== undefined)
      const merged = Object.assign({}, node.props, kids.length || !node.props.children ? { children: kids.length ? kids : node.props.children } : {})
      return expand(node.type(merged), depth + 1)
    }
    return { type: node.type, props: node.props, children: expand(node.children, depth) }
  }
  // 每次渲染：hook 归零、复用 state、清空当次请求记录。
  // 返回 raw（未展开，找 Switch/Btn 这类交互组件用）和 tree（展开后，做文本断言用）。
  const render = (comp, props, children) => {
    React.reset()
    calls.length = 0
    const merged = children !== undefined ? Object.assign({}, props, { children }) : props
    const raw = panelTest[comp](merged)
    return { raw, tree: expand(raw) }
  }
  return { panelTest, React, render, calls, store, intervals, env, setReply: (r) => { fetchReply = r } }
}

// ---- 树工具 ----
const find = (node, pred) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const n of node) { const hit = find(n, pred); if (hit) return hit } return null }
  if (pred(node)) return node
  return find(node.children, pred)
}
const findAll = (node, pred, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) findAll(n, pred, out); return out }
  if (pred(node)) out.push(node)
  findAll(node.children, pred, out)
  return out
}
const text = (node) => (node == null || node === false || node === true ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join('') : text(node.children))

// ================= 1. 导航常量契约 =================

test('TABS：有 manage 无 asr；manage 在 home 组、express 组没有 asr；别名吸收 asr 关键词', () => {
  const { panelTest } = loadPanel()
  const ids = panelTest.TABS.map((t) => t.id)
  assert.ok(ids.includes('manage'), 'TABS 要有 manage（管理功能）')
  assert.ok(!ids.includes('asr'), 'TABS 不能再有独立 asr 页')
  const manage = panelTest.TABS.find((t) => t.id === 'manage')
  assert.equal(manage.label, '管理功能')
  assert.ok(!panelTest.TAB_MODS.asr, 'TAB_MODS 要删掉 asr')
  assert.ok(panelTest.TAB_MODS.voice.includes('voice'), 'voice 页还挂在 voice 模块上')

  const home = panelTest.NAV_GROUPS.find((g) => g.id === 'home')
  const express = panelTest.NAV_GROUPS.find((g) => g.id === 'express')
  assert.ok(home.tabs.includes('manage'), 'home 组要收 manage')
  assert.ok(!express.tabs.includes('asr'), 'express 组不能再有 asr')
  assert.ok(express.tabs.includes('voice'), 'express 组保留 voice')
  const grouped = new Set(panelTest.NAV_GROUPS.flatMap((g) => g.tabs))
  assert.ok(grouped.has('manage'), 'manage 必须出现在某个分组里')

  assert.ok(!Object.hasOwn(panelTest.NAV_ALIAS, 'asr'), 'NAV_ALIAS 不能再有 asr 别名')
  assert.match(panelTest.NAV_ALIAS.voice, /语音识别/, 'voice 别名要吸收「语音识别」关键词')
  assert.match(panelTest.NAV_ALIAS.voice, /听语音|转文字|asr/, 'voice 别名要吸收 asr 的检索词')
  assert.match(panelTest.NAV_ALIAS.manage, /管理功能/, 'manage 要有自己的别名')
})

test('语音页注册：curTab.voice 映射到 VoiceTab（不再是裸 Voice），TAB_KEYS 也没有 asr', () => {
  const src = CLIENT()
  assert.match(src, /voice:\s*VoiceTab\s*[,}]/, '页面表里 voice 要映射到 VoiceTab 子视图外壳')
  // 页面表里有 manage 即可（本线 manage 前后夹着 platforms/tools 等特有页，不与 overview 相邻；契约声明取本机）
  assert.match(src, /manage: Manage,/, '页面表里要注册 manage')
  assert.ok(!/\basr: Asr\b/.test(src), '页面表里不能再有 asr: Asr')
  assert.ok(!/TAB_KEYS = \{[^}]*\basr\b/.test(src), 'TAB_KEYS 里不能有 asr')
})

// ================= 3. VoiceTab 子视图 =================

const voiceSt = { config: { voice: { engine: 'windows' } }, voice: { edgeInstalled: false } }
const voiceDraft = { voice: { engine: 'windows' }, song: {}, modules: {} }

test('VoiceTab：send 视图渲染语音合成页，树里没有 Asr/AsrStatus，不打 ASR 请求、不起 5 秒轮询', () => {
  const p = loadPanel()
  const { tree } = p.render('VoiceTab', { voiceView: 'send', setVoiceView() {}, st: voiceSt, draft: voiceDraft, setDraft() {}, toast() {}, reload() {} })
  const t = text(tree)
  assert.match(t, /说话（文字转语音）/, 'send 视图要有语音合成卡')
  assert.ok(!t.includes('听语音（语音转文字）'), 'send 视图不能渲染 Asr 卡')
  assert.ok(!t.includes('DSH 识别'), 'send 视图不能挂 AsrStatus 状态条')
  // 铁约束是「无 ASR 请求、无 5 秒轮询」（语音页自己的翻唱模型列表请求不算 ASR）
  assert.ok(!p.calls.some((c) => c.url.includes('asr')), `send 视图发了 ASR 请求：${p.calls.map((c) => c.url).join(',')}`)
  assert.equal(p.intervals.filter((i) => i.ms === 5000).length, 0, 'send 视图不能起 5 秒轮询')
})

test('未选 Fish、没有外接模块也可配置 Fish；只看服务不合成、不改来源、不启动识别', () => {
  const p = loadPanel()
  const { tree } = p.render('VoiceTab', { voiceView: 'services', st: voiceSt, draft: voiceDraft,
    setDraft() { assert.fail('查看服务不该改设置') }, setVoiceView() {}, toast() {}, reload() {} })
  const key = find(tree, n => n.props['aria-label'] === 'Fish API Key')
  assert.equal(key?.props.type, 'password')
  assert.ok(text(tree).includes('音色 ID'))
  assert.equal(p.calls.length, 0)
  assert.equal(p.intervals.length, 0)
})

test('扩展服务：服务表单和多账号卡片的 React key 不冲突，切换时不残留旧表单', () => {
  const { panelTest } = loadPanel()
  const draft = { voice: { http: { headers: 'Authorization: Bearer {apiKey}' } } }
  for (const selected of ['fish-free', 'http', 'breeze', 'minimax', 'volcano']) {
    const { children } = panelTest.VoiceServices({ selected, draft })
    const [, form, accounts] = children
    assert.equal(form.children[0].props.id, selected)
    assert.equal(accounts.props.id, selected)
    assert.notEqual(form.props.key, accounts.props.key, selected)
  }
})

test('Breeze 服务的音色在前，签到单独展开；本地模式不出现账户选项', () => {
  for (const mode of ['cloud', 'local']) {
    const p = loadPanel()
    const draft = { ...voiceDraft, voice: { engine: 'breeze', breeze: { mode } } }
    const { raw } = p.render('VoiceServiceFields', { id: 'breeze', st: voiceSt, draft, setDraft() {}, toast() {}, reload() {} })
    const fold = title => find(raw, n => n.type === 'details' && text(n.children[0]) === title)
    assert.ok(fold('Breeze 声音微调'))
    const quota = fold('每日额度与签到')
    if (mode === 'cloud') {
      assert.ok(find(raw, n => n.props?.label === '音色 id'))
      assert.ok(quota && !quota.props.open)
      assert.ok(find(quota, n => n.props?.label === '自动领每日额度'))
      assert.ok(!find(quota, n => n.props?.label === '音色 id'))
    } else {
      assert.equal(quota, null)
      assert.equal(find(raw, n => n.props?.label === '账号密码'), null)
    }
  }
})

test('VoiceTab：listen 视图渲染 Asr（含 AsrStatus，首查 /voice/asr-status，起 5 秒轮询）', () => {
  const p = loadPanel()
  const { tree } = p.render('VoiceTab', { voiceView: 'listen', setVoiceView() {}, st: voiceSt, draft: voiceDraft, setDraft() {}, toast() {}, reload() {} })
  const t = text(tree)
  assert.match(t, /听语音（语音转文字）/, 'listen 视图要有 Asr 卡')
  assert.ok(!t.includes('说话（文字转语音）'), 'listen 视图不该渲染合成设置')
  assert.ok(p.calls.some((c) => c.url.endsWith('/voice/asr-status')), 'AsrStatus 要发 ASR 状态查询')
  assert.ok(p.intervals.some((i) => i.ms === 5000), 'AsrStatus 的 5 秒轮询要在挂载时起')
})

test('VoiceTab：语音子视图页签；点「听语音」切 listen；子视图选择持久化（App 侧源码契约）', () => {
  const p = loadPanel()
  const seen = []
  const { tree } = p.render('VoiceTab', { voiceView: 'send', setVoiceView: (v) => seen.push(v), st: voiceSt, draft: voiceDraft, setDraft() {}, toast() {}, reload() {} })
  const tabs = findAll(tree, (n) => n.props && n.props.role === 'tab')
  assert.deepEqual(tabs.map((t) => text(t)), ['发语音', '听语音', '扩展服务'])
  assert.equal(tabs[0].props['aria-selected'], true, 'send 是当前选中')
  assert.equal(tabs[1].props['aria-selected'], false)
  tabs[1].props.onClick()
  tabs[2].props.onClick()
  assert.deepEqual(seen, ['listen', 'services'])
  // App 侧接线（源码契约）：pickVoiceView 把选择写进 localStorage；初始值从 localStorage 恢复
  assert.match(CLIENT(), /const pickVoiceView = \(v\) => \{ setVoiceView\(v\); try \{ localStorage\.setItem\('aurabot\.voice-view', v\) \} catch \(e\) \{\} \}/, '子视图切换必须持久化到 aurabot.voice-view')
  const readView = /const \[voiceView, setVoiceView\] = useState\(\(\) => (.+)\)/.exec(CLIENT())[1]
  for (const value of ['send', 'listen', 'services', 'invalid']) {
    p.store.set('aurabot.voice-view', value)
    assert.equal(new Script('(() => ' + readView + ')()').runInNewContext(p.env), value === 'invalid' ? 'send' : value)
  }
})

// ================= 4. Manage 管理功能页 =================

test('Manage：保留命令和工具两个标签，工具折叠摘要包含名称和描述', async () => {
  const p = loadPanel()
  const props = { st: { modules: [] }, go() {} }
  const { tree } = p.render('Manage', props)
  const tabs = findAll(tree, n => n.props?.role === 'tab')
  assert.deepEqual(tabs.map(text), ['聊天命令', 'AI 工具'])
  p.setReply({ ok: true, tools: [{ instance: 'demo', name: 'lookup', description: '查询成员', plugin: '示例',
    input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, output: { type: 'boolean' } }] })
  tabs[1].props.onClick()
  p.render('Manage', props)
  await new Promise(resolve => setImmediate(resolve))
  const entry = find(p.render('Manage', props).tree, n => n.props?.className === 'ab-tool-entry')
  assert.ok(entry)
  assert.equal(entry.props.open, undefined)
  assert.equal(text(find(entry, n => n.type === 'summary')), 'lookup查询成员')
  assert.match(text(entry), /输入参数.*id.*必填.*输出参数.*boolean/s)
})

// ================= 5. 语音页「更多设置」折叠 =================

test('折叠契约：语音页低频参数收进 collapsible Card（defaultOpen=false，源码级）', () => {
  const src = CLIENT()
  const start = src.indexOf("title: '什么时候发语音'")
  assert.ok(start > 0, '语音页要有「更多设置」折叠卡')
  const end = src.indexOf('VoiceSongModel', start)
  const block = src.slice(Math.max(0, start - 120), end)
  assert.match(block, /collapsible: true, defaultOpen: false/, '折叠卡必须默认不展开')
  assert.match(block, /voice\.autoChance/, '短回复变语音概率要收进折叠卡')
  assert.match(block, /voice\.autoMaxChars/, '多短算短回复要收进折叠卡')
  assert.match(block, /voice\.emojiSeparate/, '表情和语音分开发要收进折叠卡')
  // 低频参数不能还散在外面：折叠卡之前的 Voice 主体里不再出现这三项的控件
  const voiceStart = src.indexOf('function Voice(')
  const before = src.slice(voiceStart, start)
  assert.ok(!/f\.percent\('voice\.autoChance'\)/.test(before), 'autoChance 不能留在折叠卡外')
  assert.ok(!/f\.range\('voice\.autoMaxChars'/.test(before), 'autoMaxChars 不能留在折叠卡外')
  assert.ok(!/f\.sw\('voice\.emojiSeparate'\)/.test(before), 'emojiSeparate 不能留在折叠卡外')
})

test('Card 折叠行为：defaultOpen=false 时 children 不渲染；点标题展开后出现', () => {
  const p = loadPanel()
  const props = { title: '什么时候发语音', desc: '折叠描述', collapsible: true, defaultOpen: false }
  let { tree } = p.render('Card', props, '低频参数内容')
  assert.ok(!text(tree).includes('低频参数内容'), '折叠时 children 不能进树（不渲染、不注册控件）')
  assert.match(text(tree), /▸ 展开/, '折叠态要有展开提示')
  assert.ok(!text(tree).includes('折叠描述'), '折叠时连 desc 都不该渲染')
  // 点标题（h3）展开 → 重渲染后 children 出现
  const head = find(tree, (n) => n.type === 'h3')
  assert.equal(typeof head.props.onClick, 'function', '可折叠卡的标题要可点')
  head.props.onClick()
  ;({ tree } = p.render('Card', props, '低频参数内容'))
  assert.ok(text(tree).includes('低频参数内容'), '展开后 children 要渲染')
  assert.match(text(tree), /▾ 收起/, '展开态要有收起提示')
  assert.match(text(tree), /折叠描述/, '展开后 desc 也出现')
  // 非 collapsible 的 Card 不受影响：children 直接渲染
  ;({ tree } = p.render('Card', { title: '普通卡' }, '普通内容'))
  assert.ok(text(tree).includes('普通内容'), '普通卡不折叠')
})
