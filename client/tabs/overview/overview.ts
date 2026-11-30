import { BrandMark } from '../../core/ui/brand-mark.ts'
import { ownerChoices } from '../../core/ui/bot-account.ts'
import { CommandList } from '../chat/access.ts'
import { internalFeatures } from '../../core/nav.ts'
import { confirmAction, confirmRemoval } from '../../core/ui/dialog.ts'
import { onlineOwnerTargets } from '../../../src/core/bot/owner-targets.ts'
import { pluginSettingsTab, pluginEnabled } from '../../core/nav.ts'
import { useState, useEffect, Fragment } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { ScriptTakeover, scriptSlots, useLocalScripts } from '../../core/ui/script-takeover.ts'
import { LogLine } from '../../core/log.ts'
import { Btn, Card, Empty, Select, Switch, cx, h } from '../../core/ui/ui.ts'
import { UsageSummary } from './usage.ts'
import { DebugChat } from '../system/system.ts'

function UpdateNotes({ st }) {
  const [upd, setUpd] = useState(null)
  const [notes, setNotes] = useState(null)
  useEffect(() => {
    get('/update/check').then(setUpd).catch(() => {})
    let seen = null
    try { seen = localStorage.getItem('aurabot.seenVersion') } catch (e) {}
    if (seen && seen !== st.version) get('/changelog').then((r) => r.notes && setNotes(r.notes))
    // 第一次打开（新安装）不弹更新说明，直接记下当前版本
    else if (!seen) { try { localStorage.setItem('aurabot.seenVersion', st.version) } catch (e) {} }
  }, [st.version])
  const dismiss = () => { try { localStorage.setItem('aurabot.seenVersion', st.version) } catch (e) {} setNotes(null) }
  return h(Fragment, null,
    notes ? h('div', { className: 'ab-note' },
      h('div', { className: 'ab-flex' }, h('b', null, '已更新到 v' + st.version), h('div', { className: 'ab-spacer' }), h(Btn, { small: true, kind: 'ghost', onClick: dismiss }, '知道了')),
      h('div', { style: { whiteSpace: 'pre-wrap', marginTop: 6 } }, notes)) : null,
    upd ? h('div', { className: upd.newer ? 'ab-note' : 'ab-release-version' },
      h('b', null, '当前 v' + upd.current),
      upd.latest ? ' · npm v' + upd.latest : ' · ' + upd.message,
      upd.newer ? h('div', { className: 'ab-small' }, '新版本可在 DeepSeek Harness 的插件管理中更新。') : null) : null)
}

// 老用户升级后：根目录里攒下的记忆和会话还没认领给哪个人格。认领前所有人格照旧共用这一份
function ClaimBanner({ st, toast }) {
  const [id, setId] = useState(() => ((st.personas || []).some((p) => p.id === 'dafeiyu') ? 'dafeiyu' : (st.personas || [])[0]?.id || ''))
  const [done, setDone] = useState(false)
  if (done || !st.persona?.claimPending) return null
  const claim = async () => {
    const name = ((st.personas || []).find((p) => p.id === id) || {}).name || id
    if (!await confirmAction('把升级前的记忆和会话认领给「' + name + '」？之后其他人格从下一轮起用自己的记忆和会话（一开始是空的）。只能认领一次。')) return
    const r = await post('/persona/data-owner', { id })
    toast(r.message || (r.ok ? '认领好了' : '没认领成功'), r.ok ? 'ok' : 'err')
    if (r.ok) setDone(true)
  }
  return h('div', { className: 'ab-note warn' },
    '现在每个人格可以有自己的记忆和会话了。升级前攒下的记忆和会话属于哪个人格？认领之前，所有人格照旧共用这一份。',
    h('div', { className: 'ab-flex', style: { marginTop: 6, alignItems: 'center' } },
      h('select', { className: 'ab-select', 'aria-label': '认领给哪个人格', value: id, onChange: (e) => setId(e.target.value) },
        (st.personas || []).map((p) => h('option', { key: p.id, value: p.id }, p.name))),
      h(Btn, { small: true, kind: 'primary', onClick: claim }, '认领')))
}

function Overview({ st, toast, go, openGuide }) {
  const cfg = st.config
  const s = st.stats || {}
  const accounts = (st.connections || []).filter(row => row.instanceId !== 'sandbox')
  const connected = (st.connections || []).filter(row => row.stage === 'connected')
  const targets = onlineOwnerTargets(cfg.owners || [], connected)
  const [recipient, setRecipient] = useState('')
  const [sending, setSending] = useState(false)
  const choices = ownerChoices(targets, connected)
  const destination = choices.some(option => option.value === recipient) ? JSON.parse(recipient) : undefined
  const hasOwner = targets.length > 0
  const modelReady = Boolean(cfg.modelConfirmed || (cfg.model?.model && cfg.model.provider))
  const quick = (path) => async () => {
    if (!destination || sending) return
    setSending(true)
    try {
      const result = await post(path, { target: destination })
      toast(result.message || (result.ok ? '已发送' : '发送失败'), result.ok ? 'ok' : 'err')
    } catch (error) { toast(error.message || '发送失败', 'err') }
    finally { setSending(false) }
  }
  return h('div', { className: 'ab-grid' },
    (!modelReady || !accounts.length || !cfg.owners?.length) && h(Card, { title: '开始使用', desc: '选择聊天模型、配置平台登录，再绑定人格和主人账号。',
      right: h(Btn, { kind: 'primary', onClick: () => accounts.length ? go('bots') : openGuide() }, accounts.length ? '添加或管理机器人' : '添加第一个机器人') }),
    h(UpdateNotes, { st, toast }),
    h(ClaimBanner, { st, toast }),
    !cfg.enabled ? h('div', { className: 'ab-note warn' }, '机器人总开关已关闭。平台账号已断开，聊天沙盒仍可使用。') : null,
    cfg.enabled && cfg.debug ? h('div', { className: 'ab-note warn' },
      '现在是调试：她会照常思考回复，但既不发到聊天平台，也不写任何记忆和聊天流水 —— 只出现在日志里。调试期间的对话不会被明天的记忆整理吸收，也不会影响正式上线后的她。',
      h('div', { className: 'ab-flex', style: { marginTop: 6, alignItems: 'center' } },
        h(Btn, { small: true, kind: 'primary', onClick: async () => { const r = await post('/debug/session'); toast(r.message || (r.ok ? '好了' : '没建好'), r.ok ? 'ok' : 'err') } }, '新建 / 打开调试会话'),
        h('span', { className: 'ab-muted ab-small' }, '去左侧栏「Aurabot」工作区打开它，直接在输入框里跟她说话'))) : null,
    cfg.enabled && cfg.debug ? h(Card, { title: '调试对话', desc: '在这里直接跟她说话：走她的人格和工具，但不经过聊天平台、不写记忆。和左侧栏那个调试会话是同一个会话。' }, h(DebugChat, { toast })) : null,
    st.outbox && st.outbox.count ? h('div', { className: 'ab-note warn' }, `网关还没就绪：已有 ${st.outbox.count} 条消息排队，连接后会自动补发。`) : null,
    h('div', { className: 'ab-message-stats' },
      h('div', { className: 'ab-message-stat' }, h('span', null, '今天收到'), h(Counter,{value:s.received||0})),
      h('div', { className: 'ab-message-stat' }, h('span', null, '今天发出'), h(Counter,{value:s.sent||0,delay:80}),
        h('dl', { className: 'ab-media-counts' }, [['语音', s.voice], ['表情包', s.stickers], ['图片', s.images], ['视频', s.videos]].map(([label, count]) =>
          h('div', { key: label }, h('dt', null, label), h('dd', null, count || 0)))))),
    h(UsageSummary),
    h('div', { className: 'ab-grid ab-g2' },
      h(Card, { title: 'ta现在', desc: '心情会随聊天起伏，过一阵子慢慢回到平常。' },
        h('div', { className: 'ab-flex', style: { marginBottom: 8 } }, h('b', null, st.mood.label), h('span', { className: 'ab-muted' }, st.mood.value + ' / 100')),
        h('div', { className: 'ab-mood' }, h('i', { style: { width: Math.max(4, st.mood.value) + '%' } })),
        h('div', { className: 'ab-kv', style: { marginTop: 14 } },
          h('span', null, '表情库'), h('span', null, st.stickers.count + ' 张'),
          h('span', null, '人格'), h('span', null, (st.personas.find((p) => p.id === cfg.persona.current) || {}).name || cfg.persona.current),
          h('span', null, '聊天会话'), h('span', null, Object.keys(st.sessions || {}).filter((k) => !k.startsWith('system:')).length + ' 个（在侧栏「Aurabot」工作区里）'),
        ),
      ),
      h(Card, { title: '快捷操作' },
        !hasOwner ? h('div', { className: 'ab-grid' },
          h('p', { className: 'ab-muted' }, !accounts.length ? '暂未接入任何平台。先添加适配器并登录机器人。' : !connected.length ? '机器人当前离线。连接后即可发送。' : '在机器人页面绑定主人后，即可发送自测消息。'),
          h(Btn, { small: true, onClick: () => go('bots') }, '前往机器人页面')) : h('div', { className: 'ab-flex' },
          h(Select, { ariaLabel: '接收自测与主动消息的主人私聊', value: destination ? recipient : '', onChange: setRecipient,
            placeholder: '选择机器人和主人', options: choices }),
          h(Btn, { kind: 'primary', disabled: !destination || sending || cfg.debug, onClick: quick('/test-send') }, '给主人发一条自测'),
          h(Btn, { disabled: !destination || sending || cfg.debug, onClick: quick('/purpose/fire') }, '让ta现在来找你'),
        ),
        h('p', { className: 'ab-muted ab-small', style: { marginTop: 12, marginBottom: 0 } }, '想看ta和每个人聊了什么、调了什么工具：点 DSH 侧栏「Aurabot」工作区里对应的会话，也可以直接在会话里插话。'),

      ),
    ),
    h(RecentLogs, { go }),
  )
}

const manageTabs = [
  { id: 'commands', label: '聊天命令' },
  { id: 'tools', label: 'AI 工具' },
  { id: 'plugins', label: '全部插件' },
]

function Manage(props) {
  const [view, setView] = useState('commands')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  function onTabKey(event, index) {
    const count = manageTabs.length
    const keys = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    const next = keys[event.key]
    setView(manageTabs[next].id)
    event.currentTarget.parentElement.children[next].focus()
  }
  return h('div', { className: 'ab-grid' },
    h('div', { className: 'ab-flex' }, h('div', { className: 'ab-seg', role: 'tablist', 'aria-label': '管理功能' },
      manageTabs.map(({ id, label }, index) => h('button', {
        key: id, id: 'ab-manage-' + id, type: 'button', role: 'tab', 'aria-selected': id === view,
        'aria-controls': 'ab-manage-panel', tabIndex: id === view ? 0 : -1, className: cx(id === view && 'on'),
        onClick: () => setView(id), onKeyDown: event => onTabKey(event, index),
      }, label)))),
    h('div', { id: 'ab-manage-panel', role: 'tabpanel', 'aria-labelledby': 'ab-manage-' + view },
      view === 'commands' ? h(CommandList, { st: props.st, go: props.go })
        : view === 'tools' ? h(ManageTools, { mods: props.st.modules || [], go: props.go, st: props.st })
        : h(ManagePlugins, { ...props, filter, setFilter, query, setQuery })))
}

function ManageTools({ mods, st, go }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let active = true
    get('/modules/tool-catalog').then(result => { if (active) setData(result) })
    return () => { active = false }
  }, [mods])
  return h(Card, { title: 'AI 工具' }, !data ? h('p', { role: 'status' }, '正在读取工具…')
    : data.ok === false ? h('p', { role: 'alert' }, data.message)
    : !data.tools?.length ? h('p', { className: 'ab-muted' }, '当前没有插件向 AI 提供工具。')
    : data.tools.map(tool => h('details', { className: 'ab-tool-entry', key: tool.instance + '/' + tool.name },
      h('summary', null, h('strong', null, tool.name), h('span', { className: 'ab-muted' }, tool.plugin)),
      h('p', null, tool.description || '此工具将在匹配会话中提供详细定义。'),
      h(ToolParameters, { title: '输入参数', schema: tool.input }), h(ToolParameters, { title: '输出参数', schema: tool.output }),
      h(Btn, { small: true, onClick: () => go(tool.instance.includes('@') ? 'ext:' + tool.instance : pluginSettingsTab(tool.moduleId, mods.find(m => m.id === tool.moduleId)?.kind, st)) }, '打开插件设置'))))
}

function ToolParameters({ title, schema }) {
  const fields = Object.entries(schema?.properties || {})
  return h('section', { className: 'ab-tool-parameters' }, h('strong', null, title),
    !schema ? h('p', null, '尚未声明') : fields.length ? h('dl', null, fields.map(([name, field]: [string, any]) =>
      h('div', { key: name }, h('dt', null, h('code', null, name)), h('dd', null,
        [field.type, schema.required?.includes(name) && '必填', field.description].filter(Boolean).join(' · ')))))
      : h('p', null, schema.type === 'object' ? schema.additionalProperties === false ? '无参数' : '对象，字段随结果而定' : schema.type || '任意类型'),
    schema && h('details', null, h('summary', null, '查看完整结构'), h('pre', null, JSON.stringify(schema, null, 2))))

}

function ManagePlugins({ st, toast, go, onModuleChange, reloadAccounts, changePlugin, filter, setFilter, query, setQuery }) {
  const mods = st.modules || []
  const scripts = useLocalScripts(true, st.config.local)
  const [pending, setPending] = useState({})
  const setEnabled = async (id, on, from, needsAttention) => {
    setPending(p => ({ ...p, [id]: { on, from, needsAttention } }))
    try {
      const result = await changePlugin(mods.find(m => m.id === id), on)
      const updated = result?.modules?.find(m => m.id === id)
      if (updated?.error) toast(updated.error, 'err')
    } catch (error) { toast(error.message, 'err') }
    finally { setPending(p => { const next = { ...p }; delete next[id]; return next }) }
  }
  const uninstall = async mod => {
    const builtin = mod.builtin && !mod.hasUser
    const purge = await confirmRemoval(mod.name, builtin ? '可从模块市场重新安装。清理仅作用于插件专属数据目录与配置。' : '插件源码将归档到 modules/.trash。')
    if (purge === null) return
    try {
      const path = builtin ? '/modules/builtins/install-state' : mod.community ? '/modules/community/remove' : '/modules/remove'
      const result = await post(path,
        { id: mod.id, installed: false, purge })
      if (result.ok) onModuleChange({ ...result, modules: result.modules || result.list })
      toast(result.message, result.ok ? 'ok' : 'err')
    } catch (error) { toast(error.message, 'err') }
  }
  const removeAccount = async account => {
    const label = account.nickname || account.selfId || account.instanceId
    if (!await confirmAction('断开「' + label + '」并删除该实例配置？')) return
    try {
      const result = await post('/panel/connect/remove', { instance: account.instanceId })
      if (!result.ok) throw new Error(result.message || '删除失败')
      await reloadAccounts()
      toast('机器人实例已删除', 'ok')
    } catch (error) { toast(error.message, 'err') }
  }
  const rows = mods.filter(mod => !internalFeatures.has(mod.id)).flatMap(mod => {
    if (mod.kind === 'adapter') {
      const accounts = (st.connections || []).filter(account => account.instanceId.split('@')[0] === mod.id)
      const instances = new Map<string, (typeof accounts)[number]>()
      for (const account of accounts) {
        if (account.configured === false) continue
        if (!instances.has(account.instanceId) || account.status === 'online') instances.set(account.instanceId, account)
      }
      return [...instances.values()].map(account => {
        const enabled = account.stage !== 'disabled' && account.reason !== '已停用'
        const online = enabled && account.status === 'online'
        const kind = online ? 'ok' : enabled ? 'blocked' : 'off'
        const label = account.nickname || account.selfId || ''
        return { mod: { ...mod, name: label ? mod.name + ' · ' + label : mod.name, description: account.instanceId },
          account, enabled, kind, badge: [online ? 'ok' : enabled ? 'warn' : '', online ? '已连接' : enabled ? account.reason || '等待连接' : '已停用'],
          wait: null, script: null, needsAttention: kind === 'blocked' }
      })
    }
    const enabled = pluginEnabled(mod)
    const wait = pending[mod.id]
    const kind = wait?.from || (!enabled ? 'off' : mod.error || !mod.running ? 'blocked' : 'ok')
    const script = scripts.find(s => s.slot === scriptSlots[mod.id])
    const badge = wait ? ['warn', wait.on ? '启用中…' : '停用中…'] : { ok: ['ok','运行中'], off: ['','已停用'], blocked: ['warn','待处理'] }[kind]
    if (!wait && kind === 'ok' && mod.serviceState && mod.serviceState !== 'ready') {
      badge[0] = 'warn'
      badge[1] = mod.serviceState === 'testing' ? '正在检测服务' : mod.serviceState === 'failed' ? '服务测试失败' : '服务待验证'
    }
    return [{ mod, account: null, enabled, script, kind, badge, wait, needsAttention: wait?.needsAttention ?? (badge[0] === 'warn') }]
  })
  const groups = [
    { id: 'all', label: '全部', items: rows },
    { id: 'on', label: '已启用', items: rows.filter(row => row.enabled) },
    { id: 'attention', label: '需关注', items: rows.filter(row => row.needsAttention) },
    { id: 'off', label: '已停用', items: rows.filter(row => !row.enabled) },
  ]
  const needle = query.trim().toLowerCase()
  const visible = groups.find(group => group.id === filter).items.filter(({ mod }) =>
    !needle || [mod.name, mod.id, mod.description].some(value => value?.toLowerCase().includes(needle)))
  return h('section', { className: 'ab-manager', 'aria-label': '插件管理' },
    h('div', { className: 'ab-manager-bar' },
      h('div', { className: 'ab-manager-filters', role: 'group', 'aria-label': '按状态筛选' }, groups.map(group =>
        h('button', { key: group.id, type: 'button', 'aria-pressed': filter === group.id, onClick: () => setFilter(group.id) },
          group.label, h('small', null, group.items.length)))),
      h('input', { type: 'search', className: 'ab-input', 'aria-label': '搜索插件', placeholder: '搜索插件…', value: query, onChange: e => setQuery(e.target.value) })),
    h('div', { className: 'ab-manager-heading', 'aria-hidden': true },
      h('span', null, '功能名称'), h('span', null, '说明'), h('span', null, '状态'), h('span', null, '操作')),
    h('ul', { className: 'ab-manager-list' }, visible.map(({ mod, account, enabled, kind, script, badge, wait, needsAttention }) =>
      h('li', { key: account?.instanceId || mod.id, className: 'ab-manager-row', 'data-attention':needsAttention||undefined },
        h('button', { type: 'button', className: 'ab-manager-name', title: '打开' + mod.name + '设置',
          onClick: () => go(account ? 'ext:' + account.instanceId : pluginSettingsTab(mod.id, mod.kind, st)) }, h('span', null, mod.name), h('i', { 'aria-hidden': true })),
        h('div', { className: 'ab-manager-description' }, mod.description && h('p', null, mod.description),
          h(ScriptTakeover, { script }), mod.error && h('p', { className: 'ab-manager-error' }, mod.error),
          kind === 'blocked' && h(Btn, { small: true, onClick: () => go('logs') }, '查看日志')),
        h('span', { className: 'ab-manager-status', role: 'status' },
          h('i', { className: wait ? 'ab-spin' : cx('ab-dot', badge[0]), 'aria-hidden': true }), badge[1]),
        h('div', { className: 'ab-manager-actions' }, account ? h(Btn, { small: true, onClick: () => removeAccount(account) }, '删除实例') : h(Switch, { on: wait ? wait.on : enabled, disabled: Boolean(wait), onChange: v => setEnabled(mod.id, v, kind, needsAttention),
          title: (enabled ? '停用' : '启用') + mod.name }),
          !account && (mod.hasUser || mod.builtin) && h('details', { className: 'ab-manager-more', onBlur: e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false } },
            h('summary', { 'aria-label': mod.name + '的更多操作' }, '•••'),
            h('button', { type: 'button', className: 'ab-manager-uninstall',
            disabled: Boolean(wait), onClick: () => uninstall(mod), 'aria-label': '卸载' + mod.name }, '卸载')))))),
    !visible.length && h('p', { className: 'ab-manager-empty', role: 'status' }, needle ? '没有匹配的插件' : '此状态下暂无插件'))
}

/** 「关于」页：三张通栏大卡（这是谁 / 加入我们 / 核心开发者），贡献者与许可默认折叠。
 *  只读展示，没有设置项。「核心开发者」写死三个人；「贡献者」里的头像墙走 contrib.rocks 自动更新，
 *  文字名单取自 GitHub contributors 与版本说明（含没有 commit 的反馈者）。
 *  仓库已从个人账号迁到 aureth-labs 组织：主仓 + 模块仓（模块市场/桌宠素材都在模块仓）。 */

function Counter({value,delay=0}){
  const [shown,show]=useState(value)
  useEffect(()=>{
    if(!window.requestAnimationFrame||window.matchMedia('(prefers-reduced-motion: reduce)').matches){show(value);return}
    let frame=0;const start=performance.now()+delay
    const tick=now=>{const t=Math.min(1,Math.max(0,(now-start)/900));show(Math.round(value*(t===1?1:1-2**(-10*t))));if(t<1)frame=requestAnimationFrame(tick)}
    frame=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(frame)
  },[value,delay])
  return h('strong',null,shown.toLocaleString())
}

function About({ st }) {
  const [storage,setStorage]=useState('—'),[copied,setCopied]=useState(false)
  useEffect(()=>{let mounted=true;get('/modules').then(r=>{if(mounted && r.dir)setStorage(r.dir.replace(/[\\/]modules[\\/]?$/,''))}).catch(()=>{});return ()=>{mounted=false}},[])
  useEffect(()=>{if(copied){const timer=setTimeout(()=>setCopied(false),1600);return ()=>clearTimeout(timer)}},[copied])
  const repo = 'https://github.com/aureth-labs/dsh-aurabot-qq'
  const mods = 'https://github.com/shangxueink/dsh-aurabot-qq-market-dev-plugins'
  const gh = (name) => h('a', { key: 'gh-' + name, href: 'https://github.com/' + name, target: '_blank', rel: 'noreferrer' }, '@' + name)
  // 兜底名单：接口读不到时用这份；平时优先用 /about/contributors 动态拉取（GitHub contributors）
  const fallbackCoders = ['accomplish07zrh-eng', 'baihengaead', 'RookieApe-tao', 'GitNekopedia', 'Chsw-CC', 'chsw', 'Emotionana', 'Nightc-c', 'Fallen-plum-blossom']
  const reporters = ['cxin21', 'zhuyi314', '38213063', 'HuaGyuu', 'CYyare', 'yunxirumo', 'XiongYachao']
  const [remote, setRemote] = useState(null)
  useEffect(() => {
    let alive = true
    get('/about/contributors').then((r) => { if (alive && r && r.ok && Array.isArray(r.list) && r.list.length) setRemote(r) })
    return () => { alive = false }
  }, [])
  const coders = remote ? remote.list.map((x) => x.login) : fallbackCoders
  // 头像墙每天换一个查询参数，避免浏览器/CDN 按 3 天缓存卡住不更新
  const wallSrc = 'https://contrib.rocks/image?repo=aureth-labs/dsh-aurabot-qq&v=' + new Date().toISOString().slice(0, 10)
  const kv = (rows) => h('div', { className: 'ab-kv' }, rows.flatMap(([k, v]) => [h('span', { key: k }, k), h('span', { key: k + '-v' }, v)]))
  const copyGroup = (e) => { try { navigator.clipboard.writeText('1130575035'); e.target.textContent = '已复制'; setTimeout(() => { e.target.textContent = '复制' }, 1500) } catch (error) {} }
  // 核心开发者：仓库创建者 + 两位主要贡献者（只展示头像与名字，不标具体模块）
  const devs = ['accomplish07zrh-eng', 'baihengaead', 'RookieApe-tao']
  const dev = (n) => h('div', { key: 'dev-' + n, className: 'ab-dev' },
    h('div', { className: 'av' }, n.slice(0, 1).toUpperCase(),
      h('img', { src: 'https://github.com/' + n + '.png?size=96', alt: n, loading: 'lazy', referrerPolicy: 'no-referrer', onError: (e) => { e.currentTarget.style.display = 'none' } })),
    h('div', { className: 'who' },
      h('a', { className: 'nm', href: 'https://github.com/' + n, target: '_blank', rel: 'noreferrer', title: n }, '@' + n)))
  const fold = (title, open, children) => h('details', { key: title, className: 'ab-about-sum' },
    h('summary', null, title),
    h('div', { className: 'inner' }, children))
  return h('div', { className: 'ab-grid' },
    h('section',{className:'v2-about'},h(BrandMark,{size:160,orbit:true}),h('h2',null,'AuraBot'),
      h('button',{type:'button',className:'ab-btn sm',disabled:!st.version,onClick:async()=>{try{await navigator.clipboard.writeText(st.version);setCopied(true)}catch{}}},h('code',null,copied?'已复制':st.version?'v'+st.version:'—')),
      h('p',null,'住在聊天里的 AI 伙伴'),h('small',null,'灵境以太')),
    h(Card,{title:'运行信息'},kv([['运行时长',st.startedAt?Math.max(0,Math.floor((Date.now()-st.startedAt)/60000))+' 分钟':'—'],['已装插件数',st.modules?.length??'—'],['机器人数',st.connections?.length??'—'],['存储位置',storage]])),
    h(Card, { className: 'ab-about-lead', title: 'Aurabot · 住在聊天里的 AI 伙伴「大肥鱼」🐟', desc: 'v' + st.version + ' · 面板 API v' + (st.apiVersion || '?') },
      h('p', null, '一个 DeepSeek Harness 插件，由 aureth-labs 组织维护，通过平台适配器接入 QQ、Telegram 等任意聊天平台，每个机器人地位相同。聊天、语音、表情包、日记这些是插件自带的本事；平台适配器、桌宠、群管这些在「模块市场」一键安装，模块本体都在模块仓库里，也可以自己写。'),
      h('div', { className: 'ab-flex', style: { marginTop: 14 } },
        h('a', { key: 'repo', className: 'ab-btn sm', href: repo, target: '_blank', rel: 'noreferrer' }, 'GitHub 主仓库'),
        ...[['更新日志','/blob/beta/CHANGELOG.md'],['问题反馈','/issues'],['开源许可','/blob/beta/LICENSE']].map(([label,path])=>h('a',{key:path,className:'ab-btn sm',href:repo+path,target:'_blank',rel:'noreferrer'},label)),
        h('a', { key: 'mods', className: 'ab-btn sm', href: mods, target: '_blank', rel: 'noreferrer' }, '模块仓库'),
        h('a', { key: 'doc', className: 'ab-btn sm', href: 'https://aureth-labs.github.io/dsh-aurabot-qq-docs/', target: '_blank', rel: 'noreferrer' }, '用户手册'),
      ),
      h('p', { className: 'ab-muted ab-small', style: { marginTop: 10, marginBottom: 0 } }, '社区插件的源码与安装说明可以在模块仓库中查看。'),
    ),
    h(Card, { className: 'ab-about-lead', title: '加入我们', desc: '交流、报 bug、提代码都在这儿。' },
      h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', gap: 12 } },
        h('span', { key: 'qq', className: 'ab-about-chip' }, 'QQ 交流群 ', h('b', null, '1130575035'),
          h('button', { key: 'cp', type: 'button', className: 'ab-btn sm', onClick: copyGroup }, '复制')),
        h('a', { key: 'issue', className: 'ab-btn sm', href: repo + '/issues', target: '_blank', rel: 'noreferrer' }, '报 bug / 提需求'),
        h('a', { key: 'pr', className: 'ab-btn sm', href: repo + '/pulls', target: '_blank', rel: 'noreferrer' }, '提代码（PR）'),
        h('a', { key: 'modpr', className: 'ab-btn sm', href: mods + '/pulls', target: '_blank', rel: 'noreferrer' }, '提交模块（模块仓库 PR）'),
      ),
      h('p', { className: 'ab-muted ab-small', style: { marginTop: 12 } }, '提 issue / PR 前先翻一下有没有重复；群里问问题时尽量带上「日志」页的报错和版本号。'),
    ),
    h(Card, { className: 'ab-about-lead', title: '核心开发者', desc: '从第一行代码到现在，主要靠这三位在写。' },
      h('div', { className: 'ab-devs' }, devs.map(dev)),
      h('p', { className: 'ab-muted ab-small', style: { marginTop: 12, marginBottom: 0 } }, '仓库现由 aureth-labs 组织维护，由 @accomplish07zrh-eng 创建；点名字进 GitHub 主页，其余帮忙的见下面「贡献者」。'),
    ),
    fold('贡献者（' + (coders.length + reporters.length) + ' 人）', false,
      h('div', null,
        // 头像墙由 contrib.rocks 按仓库提交记录自动生成，有新人提交就会自己更新，不用改代码
        h('a', { key: 'wall', className: 'ab-contrib', href: repo + '/graphs/contributors', target: '_blank', rel: 'noreferrer', title: '在 GitHub 上查看贡献者列表' },
          h('img', { src: wallSrc, alt: '贡献者头像墙', loading: 'lazy', referrerPolicy: 'no-referrer', onError: (e) => { e.currentTarget.style.display = 'none' } })),
        h('p', { className: 'ab-muted ab-small', style: { marginTop: 0, marginBottom: 12 } }, '上面这排头像由 contrib.rocks 按提交记录自动更新（地址每天换一次，避免被浏览器缓存卡住）；下面「写代码的」名单从 GitHub contributors 实时拉取，读不到时用内置名单兜底。'),
        h('div', { style: { marginBottom: 8 } }, h('b', { style: { fontSize: 13 } }, '写代码的')),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', gap: 8 } },
          coders.map((n) => h('span', { key: n, className: 'ab-pill' }, gh(n)))),
        h('div', { style: { margin: '12px 0 8px' } }, h('b', { style: { fontSize: 13 } }, '报问题、提建议的')),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', gap: 8 } },
          reporters.map((n) => h('span', { key: n, className: 'ab-pill' }, gh(n)))),
        h('p', { className: 'ab-muted ab-small', style: { marginTop: 12, marginBottom: 0 } }, '名单来自 GitHub contributors 与版本说明（CHANGELOG.md）；「导航布局」「群头衔回复过滤」两个社区扩展的思路也做进了面板和聊天中枢，一并谢过。'),
      )),
    fold('许可与鸣谢', false,
      h('div', null,
        kv([
          ['插件代码', h('span', { key: 'mit' }, 'MIT License（见仓库 LICENSE）')],
          ['「大肥鱼」形象', h('span', { key: 'cc' }, 'CC BY-NC-SA 4.0（署名 · 非商业 · 相同方式共享）')],
          ['参考插件', h('span', { key: 'yuu' }, gh('Yuuyuko-uu'), ' 的 dsh-qq-bridge / speak-up / mood / memory（MIT，只借鉴踩坑经验）')],
          ['其他署名', h('span', { key: 'tp' }, 'qq-bridge / QSH、surfcore purpose-engine 等，见 THIRD-PARTY-NOTICES.md')],
        ]),
        h('p', { className: 'ab-muted ab-small', style: { marginTop: 12, marginBottom: 0 } }, '素材包体积大（50MB+），不进本仓库：放独立模块仓 ', h('a', { href: 'https://github.com/aureth-labs/dsh-aurabot-qq-mods', target: '_blank', rel: 'noreferrer' }, '桌宠素材仓库'), ' 的 pet-pack/，插件缺包时会按设置里的地址自动下载落位。'),
      )),
  )
}

function RecentLogs({ go }) {
  const [items, setItems] = useState(null)
  useEffect(() => {
    let alive = true
    const load = () => get('/logs?limit=8&level=info').then((r) => alive && setItems(r.entries || []))
    load()
    const t = setInterval(load, 5000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return h(Card, { title: '最近动态', right: h(Btn, { kind: 'ghost', small: true, onClick: () => go('logs') }, '全部日志 →') },
    items === null ? h(Empty, { icon: '⏳', text: '加载中…' }) : items.length === 0 ? h(Empty, { text: '还没有动静' }) :
      h('div', { className: 'ab-logs', style: { maxHeight: 240 } }, items.slice().reverse().map((e, i) => h(LogLine, { key: i, e }))))
}

export { UpdateNotes, ClaimBanner, UsageSummary, Overview, Manage, About, RecentLogs }
