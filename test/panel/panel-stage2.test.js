import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadPanel as load, find, findAll, text } from '../helpers/panel-render.js'

import { readClientSource as CLIENT } from '../helpers/client-source.js'
const loadPanel = () => load(['TABS','TAB_MODS','NAV_GROUPS','NAV_ALIAS','Voice','VoiceTab','VoiceServices','VoiceServiceFields','Manage','Card','usePanelSubview'])

// ================= 1. 导航常量契约 =================

test('TABS：有 manage 无 asr；manage 在 home 组、services 组没有 asr；别名吸收 asr 关键词', () => {
  const { panelTest } = loadPanel()
  const ids = panelTest.TABS.map((t) => t.id)
  assert.ok(ids.includes('manage'), 'TABS 要有 manage（管理功能）')
  assert.ok(!ids.includes('asr'), 'TABS 不能再有独立 asr 页')
  const manage = panelTest.TABS.find((t) => t.id === 'manage')
  assert.equal(manage.label, '管理功能')
  assert.ok(!panelTest.TAB_MODS.asr, 'TAB_MODS 要删掉 asr')
  assert.ok(panelTest.TAB_MODS.voice.includes('voice'), 'voice 页还挂在 voice 模块上')

  const home = panelTest.NAV_GROUPS.find((g) => g.id === 'home')
  const services = panelTest.NAV_GROUPS.find((g) => g.id === 'services')
  assert.ok(home.tabs.includes('manage'), 'home 组要收 manage')
  assert.ok(!services.tabs.includes('asr'), 'services 组不能再有 asr')
  assert.ok(services.tabs.includes('voice'), 'services 组保留 voice')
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
      assert.equal(quota?.props.open, true)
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
  const key = 'aurabot.voice-view'
  for (const [saved, expected] of [['send','send'], ['listen','listen'], ['services','services'], ['invalid','send']]) {
    const fresh = loadPanel()
    fresh.store.set(key, saved)
    const [selected, select] = fresh.panelTest.usePanelSubview(key, 'send', ['listen','services'])
    assert.equal(selected, expected)
    select('listen')
    assert.equal(fresh.store.get(key), 'listen')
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

test('语音发送频率卡默认展开，低频参数归在同一张可折叠卡', () => {
  const p = loadPanel()
  const { raw } = p.render('Voice', { st: voiceSt, draft: voiceDraft, setDraft() {}, toast() {} })
  const card = find(raw, n => n.props?.title === '什么时候发语音')
  assert.equal(card.props.collapsible, true)
  assert.notEqual(card.props.defaultOpen, false)
  assert.deepEqual(findAll(card, n => n.props?.label).map(n => n.props.label),
    ['短回复变语音的概率', '多短算短回复', '表情和语音分开发'])
})

test('Card 折叠行为：defaultOpen=false 时 children 不渲染；点标题展开后出现', () => {
  const p = loadPanel()
  const props = { title: '什么时候发语音', desc: '折叠描述', collapsible: true, defaultOpen: false }
  let { tree } = p.render('Card', props, '低频参数内容')
  assert.ok(!text(tree).includes('低频参数内容'), '折叠时 children 不能进树（不渲染、不注册控件）')
  const trigger = node => find(node, n => n.type === 'button' && text(n) === props.title)
  assert.equal(trigger(tree).props['aria-expanded'], false)
  assert.ok(!text(tree).includes('折叠描述'), '折叠时连 desc 都不该渲染')
  // 点标题（h3）展开 → 重渲染后 children 出现
  const head = trigger(tree)
  assert.equal(typeof head.props.onClick, 'function', '可折叠卡的标题要可点')
  head.props.onClick()
  ;({ tree } = p.render('Card', props, '低频参数内容'))
  assert.ok(text(tree).includes('低频参数内容'), '展开后 children 要渲染')
  assert.equal(trigger(tree).props['aria-expanded'], true)
  assert.match(text(tree), /折叠描述/, '展开后 desc 也出现')
  // 非 collapsible 的 Card 不受影响：children 直接渲染
  ;({ tree } = p.render('Card', { title: '普通卡' }, '普通内容'))
  assert.ok(text(tree).includes('普通内容'), '普通卡不折叠')
})
