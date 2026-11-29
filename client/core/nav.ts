import React, { useState, useEffect, useRef } from './ui/react.ts'
import { useNavMenu } from './nav-menu.ts'
import { WhaleIcon, navIcon } from './ui/icons.ts'
import { Btn, Card, cx, h } from './ui/ui.ts'

// ---------------- 标签页 ----------------
type TabDef = { id: string; label: string; flag?: string; flagFn?: (cfg: any) => boolean; flagDefault?: any; ext?: any; page?: any; instance?: string; navGroup?: string }
const TABS: TabDef[] = [
  { id: 'overview', label: '概览' },
  { id: 'global', label: '全局设置' },
  { id: 'manage', label: '管理功能' },
  { id: 'bots', label: '机器人' },
  { id: 'connect', label: '工作区' },
  { id: 'character', label: '人格' },
  { id: 'access', label: '会话限制' },
  { id: 'group', label: '聊天', flag: 'group' },
  { id: 'model', label: '模型' },
  { id: 'voice', label: '语音', flag: 'voice.enabled' },
  { id: 'stickers', label: '表情包', flag: 'stickers.enabled' },
  { id: 'imagegen', label: '生图', flag: 'imageGen.enabled' },
  { id: 'video', label: '视频', flagFn: (cfg) => { const v = cfg.video || {}; const p = v.provider || 'local'; return p === 'local' ? Boolean(cfg.local && cfg.local.video) : p === 'minimax' ? Boolean(v.minimax && v.minimax.apiKeySet) : Boolean(v.custom && v.custom.createUrl && v.custom.queryUrl) } },
  { id: 'speakup', label: '主动私聊', flag: 'modules.purpose.enabled', flagDefault: true },
  { id: 'autotelic', label: '自驱引擎', flag: 'modules.autotelic.enabled' },
  { id: 'pet', label: '桌宠' },
  { id: 'mood', label: '心情', flag: 'mood.enabled' },
  { id: 'memory', label: '记忆', flag: 'memory.enabled' },
  { id: 'song', label: '翻唱', flag: 'song.enabled' },
  { id: 'local', label: '自定义服务' },
  { id: 'browser', label: '浏览器' },
  { id: 'security', label: '安全防护' },
  { id: 'market', label: '模块市场' },
  { id: 'modules', label: '已安装' },
  { id: 'backup', label: '备份' },
  { id: 'appearance', label: '设置' },
  { id: 'about', label: '关于' },
  { id: 'logs', label: '日志' },
]

// 内置标签页属于哪个模块：模块都没在跑就不显示这一页（语音识别 asr 已并入「语音」页）
const TAB_MODS = { voice: ['voice'], stickers: ['stickers'], imagegen: ['imagegen'], video: ['video'], speakup: ['speakup', 'purpose'], pet: ['pet'], mood: ['mood', 'memory'], memory: ['memory', 'persona'], song: ['song'], autotelic: ['autotelic'] }

const BUILTIN_PAGES = { browser: 'browser', chat: 'group', persona: 'character', llm: 'model', purpose: 'speakup', logger: 'logs', voice: 'voice', stickers: 'stickers', imagegen: 'imagegen', video: 'video', mood: 'mood', memory: 'memory', song: 'song', autotelic: 'autotelic', pet: 'pet' }
export const pluginTab = id => BUILTIN_PAGES[id] || 'ext:' + id
export function pluginSettingsTab(id, kind, state) {
  if (kind !== 'adapter' || state.connections?.some(account => account.instanceId === id)) return pluginTab(id)
  const first = state.config?.ext?.[id]?.instances?.[0]
  return first?.id ? 'ext:' + id + '@' + first.id : 'new-bot:' + id
}
export const pagePlugin = tab => tab.startsWith('ext:') ? tab.slice(4) : Object.keys(BUILTIN_PAGES).find(id => BUILTIN_PAGES[id] === tab)
export const pluginEnabled = mod => Boolean(mod.enabled)
export const togglePlugin = (mod, enabled) => ({ modules: { [mod.id]: { enabled } } })
const modOn = (st, id) => (st.modules || []).some((m) => m.id === id && m.running)

// 左栏分组导航：桌面常驻，手机收进抽屉；Alt+K 查找功能
const NAV_GROUPS = [
  { id: 'home', label: '控制台', icon: 'M3 10.5 12 3l9 7.5M5.5 9v11.5h13V9M10 20.5v-6h4v6', tabs: ['overview', 'manage'] },
  { id: 'self', label: '控制台设置', icon: 'M4 7h4m4 0h8M4 17h9m4 0h3M8 4v6h4V4zM13 14v6h4v-6z', tabs: ['connect', 'access', 'security', 'backup'] },
  { id: 'services', label: '服务插件', icon: 'M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.4A8 8 0 1 1 20.5 11.5zM9 13.2s1.1 1.5 3 1.5 3-1.5 3-1.5M9.5 9.6h.01M14.5 9.6h.01', tabs: ['browser', 'ext:ffmpeg', 'voice', 'imagegen', 'video', 'song', 'ext:asr', 'local'] },
  { id: 'platform', label: '浏览', icon: 'M3.5 6.5h17v11h-17zM10.5 9.8v4.4l3.8-2.2z', tabs: [] },
  { id: 'adapters', label: '平台', icon: 'M3 5h18v12H3zM8 21h8M12 17v4', tabs: ['bots'] },
  { id: 'builtin', label: '内置插件', icon: 'M4 5h16v14H4zM8 9h8M8 13h6', tabs: ['character', 'group', 'model', 'stickers', 'memory', 'mood', 'speakup', 'autotelic'] },
  { id: 'market', label: '模块', icon: 'M4 9.5 5.5 4h13L20 9.5M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20', tabs: ['market', 'modules'] },
  { id: 'plugins', label: '普通插件', icon: 'M4 5h6v3a2 2 0 1 0 4 0V5h6v14H4z', tabs: [] },
]

const navGroupById = (id) => NAV_GROUPS.find((group) => group.id === id)

// 固定入口不进入目录分组。
export const internalFeatures = new Set(['chat-tools', 'image-recovery', 'sandbox'])
const footer = ['logs', 'appearance', 'about']
const PINNED = ['global', ...footer]
const navGroupOf = (t) => PINNED.includes(t.id) ? undefined : NAV_GROUPS.find((g) => g.tabs.includes(t.id)) || navGroupById(t.navGroup) || navGroupById('market')

const navOrder = (g, t) => { const i = g.tabs.indexOf(t.id); return i >= 0 ? i : g.tabs.length - (g.tabs.includes('logs') ? 1.5 : 0) }

const NAV_ALIAS = {
  global: '主人 唤醒词 称呼 全局设置', overview: '首页 状态', manage: '管理功能 开关 启用 停用 可选功能', bots: '机器人 适配器 平台 在线 多平台 接入 连接 重连 诊断 主人', connect: '工作区 会话 文件夹 远端 桌宠直连', character: '人设 性格 设定 头像', access: '会话限制 主人 平台白名单 平台黑名单 权限 群管 改资料',
  group: '群聊 发言 白名单 仅模块 主动 窗口 插话 旁听 静默 合并 不回应 不理 屏蔽 黑名单 通用设置 继续回应 回复方式 权限与限制', model: 'ai 大模型 视觉 思考强度', voice: '语音 tts 说话 音色 edge 语音识别 听语音 转文字 asr 语音转文本', stickers: '表情 小黄脸 gif 商城表情',
  imagegen: '画图 图片', video: '视频 生视频 拍视频', speakup: '搭话 主动 目的引擎 目的 素材 立目标 小闹钟 追问', autotelic: '自驱 自主 后台 账本 审计 做梦 立项', mood: '心情', memory: '记忆 星图 联想 翻一翻 向量 重排 人物 画像 小档案 群印象 梗概 时间轴 相处经验 说话方式', song: '唱歌 翻唱 rvc 点歌',
  pet: '桌宠 宠物 悬浮窗 气泡 electron', local: '本地 接口 sd sovits', browser: '浏览器 侧边 侧边栏 ego 共享 独立窗口', security: '安全 防护 ssrf 内网 图片 下载', modules: '扩展 自己写 模板 安全模式', market: '模块 市场 插件 社区 下载 安装 桌宠 群管', logs: '日志 报错', about: '关于 关于我们 版本 许可 鸣谢 开源', backup: '备份 恢复 换电脑 迁移 导入 导出',
}

const readFolded = (): string[] => {
  const defaults = NAV_GROUPS.filter(group => group.id !== 'home').map(group => group.id)
  try { const saved = JSON.parse(localStorage.getItem('aurabot.nav-folded') || 'null'); return Array.isArray(saved) ? saved : defaults }
  catch { return defaults }
}

function NavBar({ tabs, cur, go, mark, runtimeStatus = null, mods = [], rename = () => {}, add = () => {}, remove = () => {}, toast = () => {} }: any) {
  const drawer = useRef(null)
  const menuButton = useRef(null)
  const search = useRef(null)
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState(readFolded)
  const toggle = (id) => setFolded((list) => {
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
    try { localStorage.setItem('aurabot.nav-folded', JSON.stringify(next)) } catch {}
    return next
  })
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    const resize = () => { drawer.current?.close(); setOpened(false); setMobile(media.matches) }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const open = (focusSearch = false) => {
    if (mobile && !drawer.current?.open) {
      const group = navGroupOf(cur)
      if (group) setFolded(list => list.filter(id => id !== group.id))
      drawer.current?.showModal()
      setOpened(true)
    }
    if (!mobile || focusSearch) search.current?.focus()
  }
  useEffect(() => {
    if (opened) drawer.current?.querySelector('.ab-tree-item[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [opened])
  useEffect(() => {
    const shortcut = (event) => {
      if (event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); open(true) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [mobile, cur.id])
  const needle = query.trim().toLowerCase()
  const matches = (page, group = '') => [page.label, page.navLabel, group, page.id, NAV_ALIAS[page.id]].join(' ').toLowerCase().includes(needle)
  const pinned = PINNED.map(id => tabs.find(page => page.id === id)).filter(page => page && matches(page))
  const routes = tabs.filter(page => page.page)
  const groups = NAV_GROUPS.map(group => ({
    ...group, pages: tabs.filter(page => !page.page && navGroupOf(page)?.id === group.id && matches(page, group.label))
      .sort((first, second) => navOrder(group, first) - navOrder(group, second)),
  })).filter(group => group.pages.length)
  const select = page => { go(page.id); setQuery(''); drawer.current?.close() }
  const plugin = t => {
    if (internalFeatures.has(t.page?.moduleId)) return null
    const m = mods.find(m => m.id === (t.page?.moduleId || t.ext || pagePlugin(t.id)))
    return m && { ...m, instance: t.instance, tab: t.id.startsWith('ext:') ? t.id : pluginTab(m.id) }
  }
  const menu = useNavMenu({ select, rename, add, remove, toast })
  const item = page => h('button', { key: page.id, type: 'button', className: 'ab-tree-item', 'data-tab': page.id, 'aria-current': page.id === cur.id ? 'page' : undefined,
    ...menu.events(page, plugin(page)), onClick: () => select(page) }, h('span', null, page.navLabel || page.label), mark(page))
  const mediaTabs = new Set(['voice', 'imagegen', 'video', 'song', 'ext:asr', 'local'])
  const serviceItems = pages => {
    const media = pages.filter(page => mediaTabs.has(page.id))
    return [pages.filter(page => !mediaTabs.has(page.id)).map(item), media.length > 0 &&
      h('section', { key: 'media', className: 'ab-media-nav', 'aria-label': '多媒体功能' },
        h('h3', null, '多媒体功能'), media.map(item))]
  }
  const navigation = h('nav', { className: 'ab-directory', 'aria-label': '功能导航' },
    h('div', { className: 'ab-brand' }, h(WhaleIcon, { size: 25 }), 'AuraBot'),
    h('input', { type: 'search', className: 'ab-input', ref: search, placeholder: '查找功能', 'aria-label': '查找功能', value: query,
      onChange: event => setQuery(event.target.value), onKeyDown: event => {
        const first = pinned.find(p => p.id === 'global') || groups[0]?.pages[0] || pinned[0]
        if (event.key === 'Enter' && first) select(first)
      } }),
    h('div', { className: 'ab-pinned' }, pinned.filter(p => p.id === 'global').map(item)),
    h('div', { className: 'ab-tree' },
      groups.map(group => {
        const active = group.pages.some((page) => page.id === cur.id)
        const open = Boolean(needle) || !folded.includes(group.id)
        return h('section', { key: group.id, 'data-group': group.id, className: cx(open && 'open', active && 'active') },
          h('h2', null, h('button', { type: 'button', className: 'ab-tree-head', 'aria-expanded': open, onClick: () => toggle(group.id) },
            navIcon(group.icon), h('span', null, group.label), h('svg', { className: 'chev', viewBox: '0 0 24 24', 'aria-hidden': true }, h('path', { d: 'm9 6 6 6-6 6' })))),
          h('div', { className: 'ab-tree-body', inert: open ? undefined : '' },
            h('div', { className: 'ab-tree-list' },
              open && (group.id === 'services' ? serviceItems(group.pages) : group.pages.map(item)))))
      }),
      groups.length || pinned.some(p => p.id === 'global') ? null : h('p', { role: 'status' }, '没有匹配的页面')))
  const rail = h('nav', { className: 'ab-route-rail', 'aria-label': '独立页面' },
    h('button', { type: 'button', title: (tabs.find(t => t.id === 'overview')?.navLabel === '概览' ? '控制台' : tabs.find(t => t.id === 'overview')?.navLabel) || '控制台', 'aria-label': '控制台', 'aria-current': !cur.page && !footer.includes(cur.id) ? 'page' : undefined,
      ...menu.events({ id: 'overview' }, null, true), onClick: () => select({ id: 'overview' }) }, navIcon('M3 4h18v16H3zM3 9h18M9 9v11')),
    routes.map(t => h('button', { key: t.id, type: 'button', 'data-tab': t.id, title: t.navLabel || t.label, 'aria-label': t.navLabel || t.label,
      'aria-current': t.id === cur.id ? 'page' : undefined, ...menu.events(t, plugin(t), true), onClick: () => select(t) },
      t.page.icon === 'message' ? navIcon('M4 4h16v12H9l-5 4zM8 8h8M8 12h5') : t.page.icon ? h('span', null, t.page.icon) : navIcon('M3 5h18v14H3zM3 9h18M6 7h.01M8 7h.01'))),
    runtimeStatus,
    footer.map(id => tabs.find(t => t.id === id)).filter(Boolean).map(t => h('button', { key: t.id, type: 'button', 'data-tab': t.id, title: t.navLabel || t.label, 'aria-label': t.navLabel || t.label, 'data-rail': t.id,
      'aria-current': t.id === cur.id ? 'page' : undefined, ...menu.events(t, plugin(t), true), onClick: () => select(t) },
      navIcon(t.id === 'logs' ? 'M4 4h16v16H4zM8 9h8M8 13h6' : t.id === 'appearance' ? 'M3 7h5m5 0h8M3 17h9m5 0h4M8 4h5v6H8zM12 14h5v6h-5z' : 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 11v6M12 7h.01'))))
  if (!mobile) return h('aside', { className: 'ab-sidebar' }, rail, navigation, menu.content)
  return h('div', { className: 'ab-menu-bar' },
    h('button', { type: 'button', ref: menuButton, 'aria-label': '打开菜单', 'aria-haspopup': 'dialog', 'aria-expanded': opened, onClick: () => open() }, navIcon('M4 6h16M4 12h11M4 18h16')),
    h('span', null, navGroupOf(cur)?.label || 'AuraBot'),
    h('dialog', { className: 'ab-drawer', ref: drawer, 'aria-label': '功能菜单',
      onClose: () => { setOpened(false); setQuery(''); menuButton.current?.focus({ preventScroll: true }) },
      onClick: event => { if (event.target === drawer.current && event.clientX >= drawer.current.getBoundingClientRect().right) drawer.current.close() } },
      h('button', { type: 'button', className: 'ab-drawer-close', 'aria-label': '关闭菜单', onClick: () => drawer.current.close() }, navIcon('m7 7 10 10M17 7 7 17')), rail, navigation, menu.content))
}

function ModOff({ name }) {
  return h(Card, { title: name }, h('div', { className: 'ab-muted ab-small' }, '「' + name + '」模块关着，这部分用不了。要用的话去「扩展」页把它打开。'))
}
/** 一个标签页出错时只坏这一页：显示原因和「回到概览」，不会整个面板白屏（也不会因为记住了这一页而一直白）。 */

class TabBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { try { localStorage.setItem('aurabot.tab', 'overview') } catch (e) {} }
  render() {
    if (!this.state.error) return this.props.children
    return h(Card, { title: '这一页出错了' },
      h('div', { className: 'ab-note err' }, String((this.state.error && this.state.error.message) || this.state.error)),
      h('div', { className: 'ab-small ab-muted', style: { margin: '8px 0' } }, '别的页面不受影响。把这段报错截图发给作者就行。'),
      h('div', { className: 'ab-flex' },
        h(Btn, { small: true, kind: 'primary', onClick: () => this.props.onHome && this.props.onHome() }, '回到概览'),
        h(Btn, { small: true, kind: 'ghost', onClick: () => this.setState({ error: null }) }, '再试一次')))
  }
}

class PanelBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  render() { return this.state.error ? h('div', { className: 'ab-note err' }, '这个模块的面板出错了：' + String((this.state.error && this.state.error.message) || this.state.error)) : this.props.children }
}

export { TABS, TAB_MODS, modOn, NAV_GROUPS, navGroupById, navGroupOf, navOrder, NAV_ALIAS, NavBar, ModOff, TabBoundary, PanelBoundary }
