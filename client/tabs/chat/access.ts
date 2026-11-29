import { isChannelId } from '../../../src/core/bot/id.ts'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import { SchemaField } from '../system/schema-field.ts'
import { GlobalModel } from './model.ts'
import { useState, useEffect, useRef, Fragment } from '../../core/ui/react.ts'
import { clone, get, post } from '../../core/api/api.ts'
import { getPath, isChatId, ownerIds, pct, setPath } from '../../core/ui/format.ts'
import { modOn, pluginTab } from '../../core/nav.ts'
import { Btn, Card, Choices, Empty, ListArea, Row, Seg, Select, Switch, cx, h, useField } from '../../core/ui/ui.ts'
import { PersonMemoryReset } from '../persona/persona-graph.ts'

import { chatSettingsKey, roomSettings, roomSettingsDiff } from '../../../src/chat/policy/room-settings.ts'
import { InboundAccessPage } from './inbound-access.ts'
import { IdentityDirectoryPage } from './identity-directory.ts'

const prefixField = Schema.array(Schema.object({ prefix: Schema.string().title('指令前缀（空白为无前缀）') })).default([{ prefix: '' }, { prefix: '/' }]).role('table').toField('commandPrefixes')

function OwnersField({ st, draft, setDraft }) {
  const accounts = (st.connections || []).filter(r => r.status === 'online' && r.platform !== 'sandbox' && r.instanceId?.split('@')[0] !== 'sandbox' && r.id)
  const options = accounts.map(r => ({ value: JSON.stringify([r.platform, r.id]), label: r.platform + ' · ' + (r.nickname || r.id) }))
  const rows = draft.owners || []
  const update = next => setDraft(setPath(draft, 'owners', next))
  const edit = (i, patch) => update(rows.map((row,j) => j === i ? { ...row,...patch } : row))
  return h('div', { className: 'ab-grid' }, rows.map((row,i) => {
    const key = JSON.stringify([row.platform, row.botId])
    return h('div', { key: i, className: 'ab-flex' },
      h(Select, { ariaLabel: '主人所属机器人', value: key, options: options.some(o=>o.value===key) ? options : [{value:key,label:[row.platform,row.botId || '全平台账号'].join(' · ')},...options],
        onChange: value => { const [platform, botId] = JSON.parse(value); edit(i,{ platform,botId }) } }),
      h('input', { className:'ab-input', 'aria-label':'主人 ID', placeholder:'平台上的用户 ID', value:row.userId, onChange:e=>edit(i,{userId:e.target.value.trim()}) }),
      h(Btn,{small:true,onClick:()=>update(rows.filter((_,j)=>j!==i))},'移除'))
  }), accounts.length ? h(Btn,{small:true,onClick:()=>update([...rows,{ platform:accounts[0].platform,botId:accounts[0].id,userId:'' }])},'添加主人') :
    h('span',{className:'ab-muted'},'请先连接一个平台机器人，再添加主人。沙盒的主人账号是 Admin。'))
}

function Access(props) {
  const [tab, setTab] = useState('whitelist')
  return h('div', { className: 'ab-grid' },
    h('div', { className: 'ab-restrictions-nav' }, h(Seg, { value: tab, onChange: setTab, options: [
      { value: 'whitelist', label: '平台白名单' }, { value: 'blacklist', label: '平台黑名单' },
      { value: 'directory', label: '平台权限' }, { value: 'people', label: '私聊用户' }, { value: 'groups', label: '群聊' },
    ] })),
    tab === 'directory' ? h(IdentityDirectoryPage) : tab === 'whitelist' || tab === 'blacklist' ? h(InboundAccessPage, { ...props, key: tab, blacklist: tab === 'blacklist' }) : tab === 'people' ? h(PrivatePermissions, props)
      : h(GroupPermissions, props),
  )
}

function usePermissionSave(toast, reload) {
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const save = async (path, payload) => {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    try {
      const result = await post(path, payload)
      if (!result.ok) { toast(result.message || '保存权限失败', 'err'); return false }
      if (path === '/permissions/subject' || result.changed) await reload()
      toast(result.message || '权限已保存', 'ok')
      return true
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const apply = (id, kind, changes) => save('/permissions/subject', { id, kind, changes })
  const applyMany = (ids) => save('/permissions/private-batch', { ids })
  return { busy, apply, applyMany }
}

function PrivatePermissions({ st, toast, reload }) {
  const [catalog, setCatalog] = useState(null)
  const [friendResult, setFriendResult] = useState({ account: '', rows: [] })
  const [friendAccount, setFriendAccount] = useState('')
  const [loadingFriends, setLoadingFriends] = useState(false)
  const friendRequest = useRef(0)
  const accounts = (st.connections || []).filter(row => row.status === 'online' && row.id).map(row => ({
    value: JSON.stringify([row.platform, row.id]), label: row.platform + ' · ' + (row.selfId || row.id),
  }))
  const selectedAccount = accounts.some(row => row.value === friendAccount) ? friendAccount : accounts.length === 1 ? accounts[0].value : ''
  const friends = friendResult.account === selectedAccount ? friendResult.rows : []
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState('')
  const [quickId0, setQuickId] = useState('')
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [permissionGroupsOpen, setPermissionGroupsOpen] = useState({ 功能: true })
  const { busy, apply, applyMany } = usePermissionSave(toast, reload)
  const modules = (st.modules || []).map(({ id, running, commands }) => [id, running, commands])
  const catalogVersion = JSON.stringify(modules)
  useEffect(() => {
    let active = true
    get('/permissions/catalog').then((r) => { if (active) setCatalog(r) })
    return () => { active = false }
  }, [catalogVersion])
  const loadFriends = async () => {
    if (!selectedAccount) return
    const [platform, botId] = JSON.parse(selectedAccount)
    const request = ++friendRequest.current
    setLoadingFriends(true)
    try {
      const r = await get('/permissions/friends?' + new URLSearchParams({ platform, botId }))
      if (request !== friendRequest.current) return
      if (r.ok) setFriendResult({ account: selectedAccount, rows: r.friends })
      else toast(r.message || '读取好友失败', 'err')
    } catch (error) {
      if (request === friendRequest.current) toast(error.message || '读取好友失败', 'err')
    } finally {
      if (request === friendRequest.current) setLoadingFriends(false)
    }
  }
  const cfg = st.config
  const owners = ownerIds(cfg)
  const privateAllow = (cfg.allow.private || []).map(String)
  const isOpen = (qq) => privateAllow.includes(String(qq))
  const saved = [cfg.allow.private, ...Object.values(cfg.capabilityAllow || {}), ...Object.values(cfg.commandAllow || {})]
  const ids = [...new Set(saved.flat().map(String))].filter((id) => !owners.has(id))
  const names = new Map<string, string>(friends.map(({ id, name }): [string, string] => [String(id), String(name)]))
  const q = query.trim().toLowerCase()
  const matching = [...new Set([...ids, ...names.keys()])].filter((id) => !owners.has(id) && (!q ? ids.includes(id) || names.has(id) : id.includes(q) || names.get(id)?.toLowerCase().includes(q)))
  const entries = matching.slice(0, 50)
  const id = selected || (!q ? entries[0] : '')
  const open = Boolean(id && isOpen(id))
  const has = (key) => key === 'chat' ? open : (cfg.capabilityAllow?.[key] || cfg.commandAllow?.[key] || []).includes(id)
  const canOpen = isChatId(q) && !owners.has(q) && !entries.includes(q)
  const permissions = catalog?.list || []
  const known = new Set(permissions.map(({ key }) => key))
  const inactive = Object.keys(cfg.commandAllow || {}).filter((key) => has(key) && !known.has(key))
  const quickId = quickId0.trim()
  const canQuickAdd = isChatId(quickId) && !owners.has(quickId) && !isOpen(quickId)
  const addPrivate = async (qq) => {
    if (!isChatId(qq) || owners.has(String(qq))) return
    if (await apply(String(qq), 'private', { chat: true })) { setSelected(String(qq)); setQuickId('') }
  }
  const batchTokens = batchText.split(/[\s,，;；、]+/).filter(Boolean)
  const batchValid: string[] = batchTokens.filter(isChatId)
  const batchUnique = [...new Set(batchValid)]
  const ownerCount = batchUnique.filter((value) => owners.has(value)).length
  const batchIds = batchUnique.filter((value) => !owners.has(value))
  const batchAdd = batchIds.filter((value) => !isOpen(value))
  const tooManyBatchAdd = batchAdd.length > 500
  const batchDuplicates = batchValid.length - batchUnique.length
  const batchInvalid = batchTokens.length - batchValid.length
  const toggle = ({ key, label, description }) => {
    const publicFeature = (key === 'image' && cfg.imageGen.ownerOnly === false) || (key === 'song' && cfg.song.ownerOnly === false)
    const hint = publicFeature ? `${description}。当前功能对所有白名单会话开放。` : description
    return h(Row, { key, label, hint },
      h(Switch, { on: has(key), title: label, disabled: busy, onChange: (value) => apply(id, 'private', { [key]: value }) }))
  }
  return h('div', { className: 'ab-permission-grid' },
    h(Card, { title: '私聊用户', className: 'ab-permission-card', desc: '按昵称选好友，或输入用户 ID 添加。', right: h('div', { className: 'ab-flex', style: { gap: 6, flexWrap: 'wrap' } },
      h(Select, { ariaLabel: '好友所属机器人', options: accounts, value: selectedAccount, placeholder: accounts.length ? '选择机器人' : '暂无在线机器人', onChange: value => {
        friendRequest.current++
        setLoadingFriends(false)
        setSelected('')
        setFriendAccount(value)
      } }),
      h(Btn, { small: true, kind: 'ghost', disabled: !selectedAccount || loadingFriends, onClick: loadFriends }, loadingFriends ? '读取中…' : friends.length ? '刷新好友' : '读取好友'),
      h(Btn, { small: true, kind: 'primary', onClick: () => setBatchOpen(!batchOpen) }, batchOpen ? '收起' : '批量添加')) },
      h('input', { className: 'ab-input wide', value: query, 'aria-label': '搜索已授权用户或好友昵称', placeholder: '搜索已授权用户或好友昵称', onChange: (e) => setQuery(e.target.value) }),
      h('div', { className: 'ab-flex', style: { marginTop: 6, flexWrap: 'wrap' } },
        h('input', { className: 'ab-input', style: { flex: 1, minWidth: 140 }, value: quickId0, 'aria-label': '直接输入用户 ID 添加私聊', placeholder: '输入用户 ID', onChange: (e) => setQuickId(e.target.value) }),
        h(Btn, { kind: 'primary', disabled: busy || !canQuickAdd, onClick: () => addPrivate(quickId) }, '添加私聊'),
      ),
      batchOpen ? h('div', { className: 'ab-permission-bulk' },
        h('div', { className: 'ab-flex', style: { marginBottom: 6 } },
          h('b', null, '批量添加私聊白名单'), h('div', { className: 'ab-spacer' }),
          h(Btn, { small: true, kind: 'ghost', onClick: () => setBatchOpen(false) }, '关闭')),
        h('textarea', { className: 'ab-textarea', style: { width: '100%', minHeight: 76, boxSizing: 'border-box' }, value: batchText, 'aria-label': '批量用户 ID 列表', placeholder: '粘贴用户 ID，支持换行、空格、逗号或顿号', onChange: (e) => setBatchText(e.target.value) }),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', marginTop: 6 } },
          h('span', { className: 'ab-muted ab-small' }, `可新增 ${batchAdd.length} 人 · 重复 ${batchDuplicates} 个 · 跳过主人 ${ownerCount} 个 · 格式不对 ${batchInvalid} 条`),
          h('div', { className: 'ab-spacer' }),
          h(Btn, { small: true, kind: 'primary', disabled: busy || !batchAdd.length || tooManyBatchAdd, onClick: async () => { if (await applyMany(batchAdd)) setBatchText('') } }, `批量添加 ${batchAdd.length} 人`))) : null,
      h('div', { className: 'ab-permission-people' }, entries.map((qq) => h('div', { key: qq, className: 'ab-permission-person-row' },
        h('button', {
          type: 'button', className: cx('ab-permission-person', qq === id && 'on'), 'aria-pressed': qq === id,
          disabled: busy, onClick: () => setSelected(qq),
        }, h('span', null, names.get(qq) || qq, names.get(qq) ? h('small', null, qq) : null),
        h('small', null, isOpen(qq) ? '允许私聊' : ids.includes(qq) ? '已暂停' : '未授权')),
        !isOpen(qq) ? h(Btn, { small: true, kind: 'ghost', disabled: busy, onClick: () => addPrivate(qq) }, '添加') : null))),
      canOpen ? h(Btn, { small: true, disabled: busy, onClick: () => setSelected(q) }, `查看 ${q} 的权限`) : null,
      !entries.length && !canOpen ? h('p', { className: 'ab-muted ab-small' }, q ? '没有匹配的用户' : '读取好友后可以按昵称添加；也可以在上方直接输入用户 ID。') : null,
      matching.length > entries.length ? h('p', { className: 'ab-muted ab-small' }, '请继续输入，缩小搜索范围。') : null,
    ),
    !id ? h(Card, null, h(Empty, { text: '选择一位私聊用户来管理授权' }))
      : h(Card, { title: names.get(id) || id, className: 'ab-permission-card', desc: names.get(id) ? `ID ${id}` : undefined },
        h('div', { className: 'ab-permission-options' }, toggle({ key: 'chat', label: '允许私聊', description: '关闭会暂停这个人的其他授权，重新开启即可恢复。' })),
        !open ? h('p', { className: 'ab-muted ab-small' }, '这个人目前无法私聊。可以先选好功能，开启私聊后授权生效。') : null,
        catalog?.ok === false ? h('p', { className: 'ab-note err' }, catalog.message || '读取可授权项失败') : null,
        catalog?.ok ? h(Fragment, null,
          h('div', { className: 'ab-flex', style: { margin: '10px 0', flexWrap: 'wrap' } },
            h(Btn, { small: true, disabled: busy || (open && has('help') && has('reset')), onClick: () => apply(id, 'private', { chat: true, help: true, reset: true }) }, open ? '授予会话自助' : '开放私聊和会话自助'),
            h('span', { className: 'ab-muted ab-small' }, '包含 /help、/reset')),
          ['功能', '命令', '扩展命令'].map((group) => {
            const items = permissions.filter((item) => item.group === group)
            if (!items.length) return null
            const collapsible = group !== '功能'
            const open = !collapsible || permissionGroupsOpen[group] === true
            const optionsId = `private-permissions-${group}`
            return h('section', { key: group, className: 'ab-permission-section' },
              collapsible
                ? h('div', { className: 'ab-row ab-permission-group-row' },
                  h('div', { className: 'ab-label' }, h('b', null, group)),
                  h('div', { className: 'ab-ctl' }, h('button', { type: 'button', className: 'ab-btn sm primary', 'aria-expanded': open, 'aria-controls': optionsId, onClick: () => setPermissionGroupsOpen((old) => ({ ...old, [group]: !open })) }, open ? '收起' : '展开')))
                : h('h4', null, group),
              open ? h('div', { id: optionsId, className: 'ab-permission-options' }, items.map(toggle)) : null,
            )
          }),
          inactive.length ? h('section', { className: 'ab-permission-section' }, h('h4', null, '当前不可用的授权'),
            inactive.map((key) => toggle({ key, label: key, description: '此模块命令未启用或已停止开放，可以撤销原授权。' }))) : null,
        ) : null,
        modOn(st, 'memory') ? h(Row, { label: '用户记忆' }, h(PersonMemoryReset, { key: id, qq: id, toast })) : null,
      ),
  )
}

function GroupPermissions({ st, draft, setDraft, toast, reload, go }) {
  const [input, setInput] = useState('')
  const { busy, apply } = usePermissionSave(toast, reload)
  const id = input.trim()
  const groups = st.config.allow.groups
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '群消息设置', desc: '选一个群，设置是否聊天、仅用模块，以及旁听。启用平台白名单时，还需将群加入对应机器人的白名单。' },
      h(Btn, { kind: 'primary', onClick: () => go('group') }, '打开群聊设置'),
      h('details', { open: true }, h('summary', null, '群响应模式与旁听'), h(GroupOverrides, { draft, setDraft, setSection: () => go('group') })),
      h('details', { open: true, style: { marginTop: 16 } },
        h('summary', { style: { cursor: 'pointer' } }, '直接编辑群白名单'),
        h('p', { className: 'ab-muted ab-small' }, '这里仅改名单，操作立即生效。新群默认允许 AI 聊天；已有的「仅模块」限制保留。'),
        h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } },
          h('input', { className: 'ab-input', 'aria-label': '群 ID', placeholder: '输入群 ID', value: input, onChange: (e) => setInput(e.target.value) }),
          h(Btn, { disabled: busy || !isChannelId(id) || groups.includes(id), onClick: async () => { if (await apply(id, 'group', { chat: true })) setInput('') } }, '添加群聊')),
        groups.map((qq) => h(Row, { key: qq, label: qq, hint: (st.config.group.moduleOnlyGroups || []).includes(qq) ? '仅模块' : '允许 AI 聊天' }, h(Btn, { small: true, disabled: busy, onClick: () => apply(qq, 'group', { chat: false }) }, '移除')))),
    ),
  )
}

function ResetData({ toast }) {
  const [pending, setPending] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [backup, setBackup] = useState(true)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { get('/data/reset').then(r => setPending(Boolean(r.pending))).catch(() => toast('读取数据重置状态失败', 'err')) }, [])
  const submit = async cancel => {
    setBusy(true)
    try {
      const r = await post('/data/reset', cancel ? { cancel: true } : { backup, confirmation: pending ? '重置全部数据' : text })
      if (!r.ok) return toast(r.message, 'err')
      setPending(r.pending); setConfirming(false); setText('')
      if (r.restarting) {
        sessionStorage.setItem('aurabot.reset-boot', r.bootId)
        setRestarting(true)
        window.dispatchEvent(new Event('aurabot:reset'))
      }
      toast(r.restarting ? '正在重置并重新加载 AuraBot' : r.pending ? '已预约重置，等待宿主重新加载插件' : '已取消重置', 'ok')
    } catch { toast('重置请求失败，请刷新后查看状态', 'err') } finally { setBusy(false) }
  }
  return h(Card, { title: '重置全部数据', desc: '清除账号、配置、市场插件和聊天记录，归档关联的 Harness 会话，然后自动重新加载 AuraBot。' },
    restarting ? h('p', { role:'status' }, '正在重新加载，完成后将返回概览…') : pending ? h(Row, { label: '有一条待执行的重置请求' }, h(Btn, { disabled: busy, onClick: () => submit(false) }, '重置并重新加载'), h(Btn, { disabled: busy, onClick: () => submit(true) }, '取消重置'))
      : confirming ? h(Row, { label: '输入「重置全部数据」以确认' },
        h('label', null, h('input', { type: 'checkbox', checked: backup, onChange: e => setBackup(e.target.checked) }), '保留重置前的数据备份'),
        h('input', { className: 'ab-input', autoFocus: true, 'aria-label': '重置确认文字', value: text, onChange: e => setText(e.target.value) }),
        h(Btn, { kind: 'ghost', onClick: () => { setConfirming(false); setText('') } }, '取消'),
        h(Btn, { kind: 'danger', disabled: busy || text !== '重置全部数据', onClick: () => submit(false) }, '确认重置'))
      : h(Btn, { kind: 'danger', onClick: () => setConfirming(true) }, '重置全部数据'))
}

function GlobalAccess({ st, draft, setDraft, toast, save, go }) {
  const f = useField(draft, setDraft)
  return h('div', { className: 'ab-grid' },
    h(GlobalModel, { st, draft, setDraft, toast, save, go }),
    h(Card, { title: '监听地址与端口', desc: '使用本项目的 dev 或 start 命令启动时生效。DSH 桌面端管理自己启动的控制台。' },
        h(Row, { label: '控制台运行端口' }, String(window.location.port || (window.location.protocol === 'https:' ? 443 : 80))),
        h(Row, { label: '控制台监听地址' }, h(Seg, { value: draft.consoleNetwork?.host === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
          options: [{ value:'127.0.0.1', label:'Localhost' }, { value:'0.0.0.0', label:'0.0.0.0' }],
          onChange: host => setDraft(setPath(draft, 'consoleNetwork.host', host)) }))),
    h(Card, { title: '主人', desc: '绑定平台机器人与主人账号。' },
      h(Row, { label: '主人' }, h(OwnersField, { st, draft, setDraft })),
    ),
    h(Card, { title: '称呼与指令' },
      h(Row, { label: '指令前缀' }, h(SchemaField, { field: prefixField, value: draft.commandPrefixes.map(prefix => ({ prefix: prefix ?? '' })),
        onChange: rows => setDraft(setPath(draft, 'commandPrefixes', rows.map(row => row.prefix || null))) })),
      h(Row, { label: '群聊唤醒词', hint: '每行一个称呼，所有平台共用。留空可关闭按称呼唤醒。' }, f.list('wakeWords', { placeholder: '主人' })),
      h(Row, { label: 'ta怎么称呼你' }, f.text('ownerName', { placeholder: '主人' })),
    ),
    h(Card, { title: '主人授权' },
      h(Row, { label: '主人私聊的权限', hint: '群聊永远没有电脑操作权限，这里管不到群。' },
        h('div', { style: { width: '100%' } },
          h(Choices, { value: draft.ownerLevel, onChange: (v) => setDraft(setPath(draft, 'ownerLevel', v)), options: [
            { value: 'full', label: '完整', desc: '私聊里让ta用电脑做事（查文件、跑命令、上网查）也能做' },
            { value: 'social', label: '受限', desc: '只有发表情、发动态这类平台工具，碰不到电脑' },
            { value: 'chat', label: '纯聊天', desc: '什么工具都没有，只聊天' },
          ] }),
          h('div', { className: 'ab-muted ab-small', style: { marginTop: 8 } }, '切换后会给主人私聊换一个新的 DSH 会话（旧的还在侧栏里）。'))),
    ),
    h(Card, { title: '待办通知' },
      h(Row, { label: '上报给主人', hint: '有会话在等授权、等你选东西时，ta 会用自己的话提醒你一句。' }, f.sw('notice.enabled')),
      h(Row, { label: '要授权时提醒', hint: '工具卡住、等你点批准的时候。' }, f.sw('notice.approval')),
      h(Row, { label: '要选选项时提醒', hint: '需要你选东西的时候。' }, f.sw('notice.question')),
      h(Row, { label: '合并等待（秒）', hint: '连着来几件事时先攒一会儿再提醒，免得刷屏。默认 8。' },
        // 非受控 + onChange：输入时不重渲染（不会弹回），但值实时写进 draft，不用失焦也不会丢
        h('input', {
          className: cx('ab-input', 'sm'),
          defaultValue: getPath(draft, 'notice.windowSec') ?? '',
          placeholder: '8',
          inputMode: 'numeric',
          onChange: (e) => setDraft(setPath(draft, 'notice.windowSec', e.target.value)),
        }),
        h('span', { className: 'ab-muted' }, ' 秒')),
      h(Row, { label: '在聊天里批准', hint: '回复「确认」批准这一次、回复「取消」拒绝；超时按不批。只认你的私聊回复，DSH 也能同时点。' }, f.sw('approvalViaChat')),
      h(Row, { label: '等多久算超时（秒）', hint: '在聊天里等你回复的时长，默认 300（5 分钟）。' }, f.num('approvalTimeoutSec', { min: 30, max: 1800 }), h('span', { className: 'ab-muted' }, ' 秒')),
    ),
    h(Card, { title: '任务执行' },
      h(Row, { label: '长任务模式', hint: '只在「完整」权限下生效。打开后ta能把命令放到后台跑、跑完自动回来告诉你，也能设定时任务；工具多一点，回话会稍慢。切换后同样换新会话。' },
        h(Choices, { value: draft.longTasks ? 'on' : 'off', onChange: (v) => setDraft(setPath(draft, 'longTasks', v === 'on')), options: [
          { value: 'off', label: '关', desc: '工具少一点，回话快一点' },
          { value: 'on', label: '开', desc: '干长活时能接着聊（默认）' },
        ] })),
      h(Row, { label: '后台子智能体', hint: '默认关。关着时只有你本人最近 5 分钟内说过话，模块才被允许派子智能体（拿本机命令/文件能力干活动）；打开后，定时任务这类没人应答的后台流程也能派——等于把这份能力也交给后台。' },
        h(Choices, { value: draft.subagentBackground ? 'on' : 'off', onChange: (v) => setDraft(setPath(draft, 'subagentBackground', v === 'on')), options: [
          { value: 'off', label: '关', desc: '后台任务不派子智能体（默认）' },
          { value: 'on', label: '开', desc: '后台任务也可以派子智能体' },
        ] })),
    ),
    h(WhitelistLevel, { draft, setDraft }),
    h(ResetData, { toast }),
  )
}

function WhitelistLevel({ draft, setDraft }) {
  return h(Card, { title: '名单管理', desc: '能不能在聊天里让ta改白名单。主人不能被移出；群接话和旁听设置始终只听主人私聊。各平台资料与好友申请的权限在对应适配器或工具模块的设置里。' },
    h(Row, { label: '改白名单' },
      h(Choices, { value: draft.whitelistLevel || 'owner', onChange: (v) => setDraft(setPath(draft, 'whitelistLevel', v)), options: [
        { value: 'off', label: '关', desc: '谁说都不改' },
        { value: 'owner', label: '仅主人私聊', desc: '只有你私聊让ta改才改（默认）' },
        { value: 'all', label: '所有人', desc: '白名单里的人、群里的人都能让ta改' },
      ] })))
}

/** 聊天里的主人命令一览。 */

function CommandList({ st, go }) {
  const [list, setList] = useState(null)
  const [failed, setFailed] = useState(false)
  const revision = JSON.stringify((st.modules || []).map(m => [m.id, m.commands, m.instances?.map(i => i.commands)]))
  useEffect(() => {
    let live = true
    setFailed(false)
    get('/commands').then(r => {
      if (!Array.isArray(r.list)) throw new Error('命令列表无效')
      if (live) setList(r.list)
    }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [revision])
  return h(Card, { title: '聊天命令', desc: '主人可以在任一平台的私聊或白名单群使用命令。其他人获授权后可在自己的私聊使用对应命令。' },
    failed || !list?.length ? h('p', { className: 'ab-muted', role: 'status' },
      failed ? '读取聊天命令失败，请重新打开此标签。' : list ? '当前没有已注册的聊天命令。' : '正在加载命令…') :
    h('table', { className: 'ab-table' }, h('tbody', null, list.map((c) => h('tr', { key: c.name },
      h('td', { style: { whiteSpace: 'nowrap' } }, h(Btn, { small: true, onClick: () => go(pluginTab(c.module)) }, '/' + c.name), c.aliases.length ? h('div', { className: 'ab-muted ab-small' }, c.aliases.map((a) => '/' + a).join(' ')) : null),
      h('td', null, c.description), h('td', null, h(Btn, { small: true, onClick: () => go(pluginTab(c.module)) }, (st.modules || []).find(m => m.id === c.module)?.name || c.module)))))))
}

/** 主人私聊里问起群里的事：把最近群聊流水补进当轮上下文（默认关）。 */

function OwnerBrief({ draft, setDraft }) {
  const f = useField(draft, setDraft)
  const ob = draft.group.ownerBrief || { enabled: false, lines: 12, groups: [] }
  const groups = [...new Set<string>((draft.inboundAccess?.groups || []).map(rule => String(rule.id)))]
  const [info, setInfo] = useState(null)
  useEffect(() => { get('/permissions/groups').then((r) => { if (r.ok) setInfo(r) }).catch(() => {}) }, [])
  const nameOf = (gid) => {
    const g = ((info && info.groups) || []).find((x) => x.groupId === gid)
    return g && g.name && g.name !== gid ? g.name : ''
  }
  const on = (gid) => (ob.groups || []).includes(gid)
  const toggle = (gid) => setDraft(setPath(draft, 'group.ownerBrief.groups', on(gid) ? (ob.groups || []).filter((x) => x !== gid) : [...(ob.groups || []), gid]))
  return h(Card, { title: '主人私聊：群聊摘要', right: f.sw('group.ownerBrief.enabled'),
    desc: '主人在私聊里可以接着问。机器人会参考同一账号、同一人格最近 24 小时在平台白名单群里发出的相关消息。明确问起群聊时也会查看所选群的近期摘要。' },
    h(Row, { label: '每个群给几条', hint: '越少越省上下文；最多 30 条' }, f.range('group.ownerBrief.lines', 1, 30, 1, (v) => v + ' 条')),
    h(Row, { label: '只取哪些群', hint: '没勾 = 所有白名单群；只列白名单里的群' },
      groups.length
        ? h('div', { className: 'ab-flex' }, groups.map((gid) => h('button', { key: gid, type: 'button', className: cx('ab-chip', on(gid) && 'on'), onClick: () => toggle(gid) },
          (on(gid) ? '✓ ' : '') + (nameOf(gid) || '群'), h('span', { className: 'n' }, gid))))
        : h('span', { className: 'ab-muted ab-small' }, '先在「会话限制 → 平台白名单」添加群或频道。')),
    h('div', { className: 'ab-muted ab-small', style: { marginTop: 6 } }, 'ta只会当成自己最近在群里看到的，不会把群聊原文说成是主人发的。'))
}

function MemberFilter({ draft, setDraft }) {
  const value = draft.memberFilter || { enabled: true, rules: [] }
  const rules = value.rules
  const [input, setInput] = useState('')
  const [selected, setSelected] = useState('')
  const qq = input.trim()
  const current = rules.find(r => r.userId === selected) || rules[0]
  const saveRules = next => setDraft(setPath(draft, 'memberFilter', { ...value, rules: next }))
  const change = patch => saveRules(rules.map(r => r.userId === current.userId ? { ...r, ...patch } : r))
  const owners = ownerIds(draft)
  const valid = isChatId(qq) && !owners.has(qq)
  return h(Card, { title: '不回应的人', right: h(Switch, { title: '启用不回应名单', on: value.enabled, onChange: enabled => setDraft(setPath(draft, 'memberFilter', { ...value, enabled })) }),
    desc: '在所选群里不回应这些人，包括 @、引用、戳一戳和模块指令。私聊和主人不受影响。' },
    !value.enabled ? h('p', { className: 'ab-note warn' }, '名单已暂停，下面的规则暂不生效。') : null,
    h('div', { className: 'ab-flex', style: { marginBottom: 12 } },
      h('input', { className: 'ab-input', 'aria-label': '添加不回应的用户 ID', placeholder: '输入一个用户 ID', value: input, onChange: e => setInput(e.target.value) }),
      h(Btn, { small: true, disabled: !valid || (rules.length >= 100 && !rules.some(r => r.userId === qq)), onClick: () => {
        if (!rules.some(r => r.userId === qq)) saveRules([...rules, { userId: qq, scope: 'groups', groups: [] }])
        setSelected(qq); setInput('')
      } }, rules.some(r => r.userId === qq) ? '查看' : '添加')),
    qq && !valid ? h('p', { className: 'ab-note warn' }, owners.has(qq) ? '主人不会被屏蔽，无需添加。' : '用户 ID 只能含字母、数字和 _ . @ : -，最长 64 位。') : null,
    h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', maxHeight: 160, overflowY: 'auto' } }, rules.map(r =>
      h('button', { type: 'button', key: r.userId, className: cx('ab-chip', current?.userId === r.userId && 'on'), 'aria-pressed': current?.userId === r.userId, onClick: () => setSelected(r.userId) },
        r.userId, h('span', { className: 'n' }, r.scope === 'all' ? '所有群' : r.groups.length ? r.groups.length + ' 个群' : '待选群')))),
    !current ? h('p', { className: 'ab-muted' }, '名单为空，没有屏蔽任何人。') : h('div', { key: current.userId, style: { marginTop: 16 } },
      h('div', { className: 'ab-flex' }, h('b', null, current.userId), h('div', { className: 'ab-spacer' }),
        h(Btn, { small: true, kind: 'ghost', onClick: () => saveRules(rules.filter(r => r.userId !== current.userId)) }, '移出不回应名单')),
      owners.has(current.userId) ? h('p', { className: 'ab-note' }, '这是当前主人，规则不会拦截此人。') : null,
      h(Row, { label: '在哪些群不回应' }, h(Select, { ariaLabel: current.userId + ' 不回应范围', value: current.scope,
        options: [{ value: 'groups', label: '仅指定群' }, { value: 'all', label: '所有群（含以后加入的群）' }], onChange: scope => change({ scope }) })),
      current.scope === 'groups' ? h(Row, { label: '指定群号', hint: '一行一个，也可用逗号分隔。留空不生效，不会自动变成所有群。' },
        h(ListArea, { value: current.groups, placeholder: '填写要生效的群 ID', onChange: groups => change({ groups }) })) : null,
      current.scope === 'groups' && !current.groups.length ? h('p', { className: 'ab-note' }, '还没选群，这个人暂时不会被屏蔽。') : null,
      h('p', { className: 'ab-muted ab-small' }, '点底部「保存设置」后对新消息生效；已开始的回复和旧记忆保留。')))
}

function GroupOverrides({ draft, setDraft, setSection }) {
  const overrides = draft.group.overrides || {}
  const groupIds = [...new Set([...draft.allow.groups, ...(draft.group.disabledGroups || []), ...(draft.group.moduleOnlyGroups || []), ...Object.keys(overrides), ...(draft.memory.passiveGroups || [])])]
  const [newGid, setNewGid] = useState('')
  const [selected, setSelected] = useState('')
  const selectedId = groupIds.includes(selected) ? selected : groupIds[0]
  const groupId = newGid.trim()
  const validGroupId = isChannelId(groupId)
  const modeLabel = id => draft.group.disabledGroups?.includes(id) ? '不响应' : (draft.group.moduleOnlyGroups || []).includes(id) ? '仅模块' : 'AI 聊天'
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '选择群', desc: '选一个群，设置它能做什么；改好后点「保存设置」。' },
      h('div', { className: 'ab-flex', style: { marginBottom: 12 } },
        h('input', { className: 'ab-input', 'aria-label': '查找或添加群 ID', placeholder: '查找或添加群 ID', value: newGid, onChange: e => setNewGid(e.target.value) }),
        h(Btn, { small: true, disabled: !validGroupId, onClick: () => {
          if (!groupIds.includes(groupId)) setDraft(setPath(draft, 'group.overrides', { ...overrides, [groupId]: {} }))
          setSelected(groupId); setNewGid('')
        } }, groupIds.includes(groupId) ? '查看此群' : '添加群')),
      h('div', { className: 'ab-flex', style: { flexWrap: 'wrap', marginBottom: 12, maxHeight: 160, overflowY: 'auto' } },
        groupIds.filter(id => id.includes(groupId)).map(id => h('button', { key: id, type: 'button', className: cx('ab-chip', selectedId === id && 'on'), 'aria-pressed': selectedId === id,
          onClick: () => { setSelected(id); setNewGid('') } }, id, h('span', { className: 'n' }, modeLabel(id))))),
      groupId && !groupIds.some(id => id.includes(groupId)) ? h('p', { className: 'ab-muted ab-small' }, validGroupId ? '尚未设置这个群；添加后不会自动开放聊天。' : '没有匹配的群；添加时需填完整的群 ID。') : null,
      groupIds.length === 0 ? h('div', { className: 'ab-muted', style: { marginBottom: 10 } }, '输入群号后选择模式；添加一行不会自动开放聊天。') :
        [selectedId].map((gid) => {
          const raw = overrides[gid]
          const mode = draft.group.disabledGroups?.includes(gid) ? 'off' : (draft.group.moduleOnlyGroups || []).includes(gid) ? 'modules' : 'chat'
          const changeMode = value => {
            setSelected(gid)
            const n = clone(draft)
            n.allow.groups = value === 'off' ? n.allow.groups.filter(x => x !== gid) : [...new Set([...n.allow.groups, gid])]
            const disabled = n.group.disabledGroups || []
            n.group.disabledGroups = value === 'off' ? [...new Set([...disabled, gid])] : disabled.filter(x => x !== gid)
            const restricted = n.group.moduleOnlyGroups || []
            n.group.moduleOnlyGroups = value === 'chat' ? restricted.filter(x => x !== gid) : value === 'modules' ? [...new Set([...restricted, gid])] : restricted
            n.group.overrides[gid] = { ...o }
            setDraft(n)
          }
          const o = raw && typeof raw === 'object' ? raw : {}
          const chance = o.interjectChance ?? draft.group.interjectChance
          const proactive = (o.proactiveEnabled ?? draft.group.proactiveEnabled) !== false && chance > 0
          const engagedFlag = o.engagedEnabled ?? draft.group.engagedEnabled
          const engaged = typeof engagedFlag === 'boolean' ? engagedFlag : chance > 0
          const change = (key, value) => {
            const next = { ...o }
            if (value === '') delete next[key]
            else next[key] = value === 'on'
            setDraft(setPath(draft, 'group.overrides', { ...overrides, [gid]: next }))
          }
          return h('div', { key: gid, style: { borderTop: '1px solid var(--ab-line)', paddingTop: 10, marginTop: 10 } },
            h('h3', null, '群 ' + gid),
            h(Row, { label: '群响应模式' }, h(Select, { ariaLabel: '群 ' + gid + ' 响应模式', value: mode,
              options: [{ value: 'off', label: '不响应群消息' }, { value: 'modules', label: '仅模块' }, { value: 'chat', label: '允许 AI 聊天' }], onChange: changeMode }),
              mode === 'off' ? h('label', { className: 'ab-flex' }, '不响应时仍旁听',
                h(Switch, { title: '群 ' + gid + ' 不响应时仍旁听', on: (draft.memory.passiveGroups || []).includes(gid), onChange: on => {
                  const ids = draft.memory.passiveGroups || []
                  setDraft(setPath(draft, 'memory.passiveGroups', on ? [...new Set([...ids, gid])] : ids.filter(x => x !== gid)))
                } })) : null),
            mode !== 'chat' ? h('div', { className: 'ab-note' }, mode === 'modules' ? '群消息只交给模块；是否回应仍看各模块的开关、权限和时段。AI 聊天设置暂不生效。' : '群消息不触发模块或 AI。' + (!draft.enabled ? '总开关已关闭，旁听暂不记录。' : draft.debug ? '调试模式不记录记忆。' : !draft.memory.enabled ? '记忆已关闭，旁听暂不记录。' : '开启旁听只记新文字，不回复；记忆整理可能产生费用。')) : h('p', { className: 'ab-muted ab-small' }, '被 @、引用或叫名字时按规则回复，仍受总开关、暂停和次数限制。'),
            h('details', { key: gid + ':' + mode, open: true },
              h('summary', { style: { cursor: 'pointer', margin: '12px 0' } }, mode === 'chat' ? 'AI 聊天设置' : 'AI 聊天设置（开启 AI 聊天后生效）'),
            ...[['proactiveEnabled', '没人叫时主动插话'], ['engagedEnabled', '聊起来后继续回应']].map(([key, label]) =>
              h(Row, { key, label, hint: key === 'proactiveEnabled' ? '没人叫它时，是否偶尔加入话题。' : '最近 3 分钟聊过，可以继续接话，不必每次 @。' }, h(Select, { ariaLabel: '群 ' + gid + ' ' + label, value: typeof o[key] === 'boolean' ? (o[key] ? 'on' : 'off') : '',
                options: [{ value: '', label: '使用群聊通用设置' }, { value: 'on', label: '开' }, { value: 'off', label: '关' }], onChange: (v) => change(key, v) }))),
            h('div', { className: 'ab-muted ab-small' }, `接话规则：主动插话${proactive ? '开' : '关'}（基础 ${pct(chance)}%），继续回应${engaged ? '开' : '关'}。`),
            chance === 0 ? h('div', { className: 'ab-note warn' }, '概率为 0，不会主动插话；想继续接话，可以单独打开「聊起来后继续回应」。') : null,
            h('details', { open: true }, h('summary', { style: { cursor: 'pointer', margin: '12px 0' } }, '插话频率与次数'),
            h(Row, { label: '主动插话概率', hint: '留空使用通用概率；0 表示不主动插话。' },
              h('input', { className: 'ab-input sm', 'aria-label': '群 ' + gid + ' 插话概率', type: 'number', min: 0, max: 100,
                placeholder: String(pct(draft.group.interjectChance)), value: o.interjectChance == null ? '' : pct(o.interjectChance),
                onChange: (e) => { const next = { ...o }; if (e.target.value === '') delete next.interjectChance; else next.interjectChance = Math.max(0, Math.min(100, Number(e.target.value))) / 100; setDraft(setPath(draft, 'group.overrides', { ...overrides, [gid]: next })) } }),
              h('span', { className: 'ab-muted' }, '%')),
            h('p', { className: 'ab-muted ab-small' }, '继续回应不使用主动插话概率，也不受主动插话间隔和每小时上限影响。'),
            h('p', { className: 'ab-muted ab-small' }, (() => {
              const q = o.quietHours || draft.group.quietHours
              return `不主动说话：${q[0] === q[1] ? '未设置' : q.map(v => String(v).padStart(2, '0') + ':00').join('–')}；主动插话每小时最多 ${o.maxPerHour ?? draft.group.maxPerHour} 次；最多连续接话 ${o.engagedMax ?? draft.group.engagedMax} 次。`
            })()),
            h(Btn, { small: true, kind: 'ghost', title: '清除本群单独设置的接话规则；不改响应模式和旁听。', disabled: !Object.keys(o).length, onClick: () => { const n = { ...overrides }; delete n[gid]; setDraft(setPath(draft, 'group.overrides', n)) } }, '本群接话改用通用设置'))),
            h('div', { style: { marginTop: 12 } }, h(Btn, { small: true, kind: 'ghost', onClick: () => setSection('manage') },
              '管理不回应名单（本群 ' + (draft.memberFilter?.enabled ? (draft.memberFilter.rules || []).filter(r => !ownerIds(draft).has(r.userId) && (r.scope === 'all' || r.groups.includes(gid))).length : 0) + ' 人）')))
        }),
    ),
  )
}

function Group({ draft, setDraft, st }) {
  const [section, setSection] = useState('all')
  const platforms = [...new Set<string>(['sandbox', ...(st.connections || []).map(row => row.platform).filter(Boolean)])]
  const [platform, setPlatform] = useState('sandbox')
  const [channel, setChannel] = useState('')
  const [editing, setEditing] = useState('')
  const prefix = /^(group|private|channel):(.*)$/.exec(channel.trim())
  const kind = prefix?.[1] === 'private' ? 'private' : prefix?.[1] === 'channel' ? 'channel' : 'group'
  const channelId = prefix ? prefix[2].trim() : channel.trim()
  const key = platform.trim() && channelId ? chatSettingsKey({ platform: platform.trim(), type: kind, id: channelId }) : ''
  const profiles = draft.chatRooms || {}
  const label = key => JSON.parse(key).join(' / ')
  const update = next => setDraft({ ...draft, chatRooms: { ...profiles, [editing]: roomSettingsDiff(draft, next) } })
  const remove = () => {
    const remaining = { ...profiles }
    delete remaining[editing]
    setDraft({ ...draft, chatRooms: remaining })
    setEditing('')
  }
  if (editing) return h('div', { className: 'ab-grid ab-chat-settings' },
    h('div', { className: 'ab-flex' }, h(Btn, { small: true, onClick: () => setEditing('') }, '返回会话列表'),
      h('strong', null, label(editing)), h('div', { className: 'ab-spacer' }), h(Btn, { small: true, disabled: !profiles[editing], onClick: remove }, '恢复共用配置')),
    h(ChatSettingsForm, { draft: roomSettings(draft, editing), setDraft: update }))
  return h('div', { className: 'ab-grid ab-chat-settings' },
    h(Seg, { value: section, onChange: setSection, options: [{ value: 'all', label: '所有群默认' }, { value: 'single', label: '单个会话' }] }),
    section === 'all' ? h(ChatSettingsForm, { draft, setDraft }) : h(Card, { title: '单独配置会话', desc: '选择平台并填写群号或频道 ID。可用 group:、channel: 或 private: 指定类型。未改动的配置跟随共用设置。' },
      h('form', { className: 'ab-binding-form', onSubmit: event => { event.preventDefault(); if (!key) return
        if (!Object.hasOwn(profiles, key)) setDraft({ ...draft, chatRooms: { ...profiles, [key]: {} } })
        setEditing(key)
        setChannel('') } },
        h('label', null, '平台', h('select', { className: 'ab-input', required: true, value: platform, onChange: e => setPlatform(e.target.value) },
          platforms.map(id => h('option', { key: id, value: id }, id === 'sandbox' ? '沙盒' : id)))),
        h('label', null, '会话 ID', h('input', { className: 'ab-input', required: true, value: channel, placeholder: 'channel:general', onChange: e => setChannel(e.target.value) })),
        h('button', { type: 'submit', className: 'ab-btn primary', disabled: !key }, key && Object.hasOwn(profiles, key) ? '编辑会话' : '添加会话')),
      Object.keys(profiles).map(key => h(Row, { key, label: label(key) }, h(Btn, { small: true, onClick: () => setEditing(key) }, '配置')))))
}

function ChatSettingsForm({ draft, setDraft }) {
  const f = useField(draft, setDraft)
  // 「更多设置（N 项）」子折叠卡：只直显少量高频项，其余收进来（复用 Card 的折叠不渲染 children）
  const more = (title, items) => (items.length ? h(Card, { title: (title || '更多设置') + '（' + items.length + ' 项）', collapsible: true, className: 'ab-fold-sub' }, items) : null)
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '群聊通用设置', desc: '允许 AI 聊天的群默认按这些规则接话；单个群另有设置的项目优先。' },
      h('div', { className: 'ab-grp-row' },
        h(Row, { label: '没人叫时主动插话', hint: '没人叫它、也没在聊天时，偶尔加入话题。' }, f.sw('group.proactiveEnabled', { on: draft.group.proactiveEnabled !== false, title: '没人叫时主动插话' })),
        h(Row, { label: '聊起来后继续回应', hint: '最近 3 分钟聊过，可以继续接相关话题，不必每次 @。' }, f.sw('group.engagedEnabled', { on: typeof draft.group.engagedEnabled === 'boolean' ? draft.group.engagedEnabled : draft.group.interjectChance > 0, title: '聊起来后继续回应' })),
        h(Row, { label: '主动插话概率', hint: '话题越相关，实际概率可能越高；0 表示不主动插话。' }, f.percent('group.interjectChance')),
        h(Row, { label: '最多连续接话几次', hint: '聊起来后，没有人再次叫它时，最多继续回应几次。0 表示不继续接话。' }, f.range('group.engagedMax', 0, 10, 1, (v) => v + ' 次')),
      ),
      draft.group.interjectChance === 0 ? h('div', { className: 'ab-note warn' }, '概率为 0，不会主动插话；想继续接话，可以单独打开「聊起来后继续回应」。') : null),

    // 其余通用设置按用途分组。

    // 组行 ① 被叫到时怎么回：6 项流式排一行
    h(Card, { title: '被叫到时怎么回', desc: '群模式为「允许 AI 聊天」时，被 @、引用回复或叫名字会触发回复，仍受总开关、暂停和次数限制。' },
      h('div', { className: 'ab-grp-row' },
        h(Row, { label: '@ 了别人时忽略名字唤醒', hint: '消息里既 @ 了其他人又提到机器人的名字时，只按普通群消息判断是否插话。' }, f.sw('group.ignoreAtOthers')),
        h(Row, { label: '每小时必回上限', hint: '一个群里一小时内因被 @、引用、叫名字而必回的次数最多这么多，超过就不回（主人说话不受限，也不计入）；小时一过自动恢复。0 = 不限' }, f.range('group.mustMaxPerHour', 0, 100, 5, (v) => (v === 0 ? '不限' : v + ' 次'))),
        h(Row, { label: '免打扰', hint: '开启时段内，群里只有主人的消息能触发回复。' },
          h('div', { className: 'ab-quiet-period' },
            h('div', { className: 'ab-time-pair' },
              h('input', { className: 'ab-input', type: 'time', 'aria-label': '免打扰开始时间', value: draft.group.guestQuietFrom || '', onChange: e => setDraft(setPath(draft, 'group.guestQuietFrom', e.target.value)) }),
              h('span', { className: 'ab-muted ab-small' }, '至'),
              h('input', { className: 'ab-input', type: 'time', 'aria-label': '免打扰结束时间', value: draft.group.guestQuietTo || '', onChange: e => setDraft(setPath(draft, 'group.guestQuietTo', e.target.value)) })),
            h('div', { className: 'ab-quiet-status' },
              h('span', { className: 'ab-muted ab-small' }, draft.group.guestQuietFrom && draft.group.guestQuietTo ? '已启用' : '未启用'),
              h(Btn, { small: true, disabled: !draft.group.guestQuietFrom && !draft.group.guestQuietTo,
                onClick: () => setDraft(setPath(setPath(draft, 'group.guestQuietFrom', ''), 'group.guestQuietTo', '')) }, '清空时段'))))
      )),

    // 组行 ② 一条消息怎么变成回复：3 个总开关排一行
    h(Card, { title: '一条消息怎么变成回复', desc: '连发合并、合并转发、发送节奏与超时。' },
      h('div', { className: 'ab-grp-row' },
        h(Row, { label: '连发合并', hint: '人常常一口气发好几句。打开后ta会等对方说完再一起回，而不是一句一回。' }, f.sw('merge.enabled')),
        h(Row, { label: '每段都发', hint: '控制模型多个生成步骤的投递时机。最终回复中，每个 <message> 单独发送，内部用 <br/> 换行。' },
          f.select('chat.everyStep', [
            { value: false, label: '只发最后一段' },
            { value: 'auto', label: '自动（推荐）' },
            { value: true, label: '每段都发' },
          ])),
        h(Row, { label: '近似去重阈值', hint: '分条时，若这一段和上一段字面重合超过这个比例，就按「同一件事说两遍」处理：后一段顶掉前一段，只发一条。0.45 是实测的中间线（真重复 0.49 / 真补充 0.03）；设 1 等于关掉' },
          f.num('chat.dupSimilarity', { min: 0, max: 1, step: 0.05 })),
      )),

    // ===== 折叠区：其余所有组/设置项 =====

    // 折叠 A：接话节奏与时段（7 项）
    more('接话节奏与时段', [
      h(Row, { key: 'cd', label: '两次主动插话的间隔' }, f.range('group.cooldownSec', 0, 600, 10, (v) => v + ' 秒')),
      h(Row, { key: 'mph', label: '每小时最多主动插话' }, f.range('group.maxPerHour', 0, 30, 1, (v) => v + ' 次')),
      h(Row, { key: 'qh', label: '不主动说话的时段', hint: '暂停主动插话和继续接话；被 @ 等仍按规则回复，模块不受影响。起止相同表示不限制。' },
        h('input', { className: 'ab-input sm', 'aria-label': '不主动说话的开始小时', type: 'number', min: 0, max: 23, value: draft.group.quietHours[0], onChange: (e) => setDraft(setPath(draft, 'group.quietHours', [Number(e.target.value), draft.group.quietHours[1]])) }),
        h('span', { className: 'ab-muted' }, '点 到'),
        h('input', { className: 'ab-input sm', 'aria-label': '恢复主动说话的小时', type: 'number', min: 0, max: 23, value: draft.group.quietHours[1], onChange: (e) => setDraft(setPath(draft, 'group.quietHours', [draft.group.quietHours[0], Number(e.target.value)])) }),
        h('span', { className: 'ab-muted' }, '点')),
      h(Row, { key: 'bm', label: '短时间内最多回复' }, f.range('group.burstMax', 1, 20, 1, (v) => v + ' 次'), h('span', { className: 'ab-muted' }, '/'), f.range('group.burstWindowSec', 30, 600, 30, (v) => Math.round(v / 6) / 10 + ' 分钟')),
    ]),

    // 折叠 B：话题与群活跃度（3 项）
    more('话题与群活跃度', [
      h(Row, { key: 'i', label: 'ta感兴趣的话题', hint: '群里在聊这些（或ta记得相关的事）时更容易插话；一行一个' }, f.list('group.interests', { placeholder: '白米饭\n游戏\n追剧' })),
      h(Row, { key: 'r', label: '话题相关度门槛', hint: '和ta关系不大的话题就不插话；拉到 0 = 不看话题、纯随机' }, f.range('group.minRelevance', 0, 1, 0.05, (v) => (v === 0 ? '不看话题' : Math.round(v * 100) + '%'))),
      h(Row, { key: 'a', label: '群冷清时不插话', hint: '最近几分钟内消息少于这个数就不插' }, f.num('group.minRecentMessages', { min: 0 }), h('span', { className: 'ab-muted' }, '条 / '), f.num('group.activeWindowSec', { min: 30 }), h('span', { className: 'ab-muted' }, '秒')),
    ]),

    // 折叠 C：合并与发送明细（7 项）
    more('合并与发送明细', [
      h(Row, { key: 'w', label: '对方停顿多久算说完' }, f.range('merge.waitSec', 0.5, 10, 0.5, (v) => v + ' 秒')),
      h(Row, { key: 'mx', label: '最多等多久', hint: '对方一直在发也最多等这么久' }, f.range('merge.maxSec', 2, 30, 1, (v) => v + ' 秒')),
      h(Row, { key: 'gw', label: '群里停顿多久算一段', hint: '群里大家你一句我一句，多等一会儿把一段话攒齐再回；ta回上一段的时候，新消息也会先攒着' }, f.range('merge.groupWaitSec', 1, 20, 1, (v) => v + ' 秒')),
      h(Row, { key: 'gm', label: '群里最多等多久' }, f.range('merge.groupMaxSec', 3, 60, 1, (v) => v + ' 秒')),
      h(Row, { key: 'sh', label: '新会话先补看聊天记录', hint: '会话第一次开口时先读最近几条，接得上话。默认关' }, f.sw('chat.seedHistory')),
      h(Row, { key: 'rt', label: '话写在思考里也捞出来', hint: '她偶尔把要说的话全写在思考里，正文是空的，这一轮就什么都发不出去。打开后从思考里找她自己定稿的那段，找不到就不发。默认关' }, f.sw('chat.rescueFromThinking')),
      h(Row, { key: 'tt', label: '一轮最多等多久（分钟）', hint: '模型或工具卡住时，超过这么多分钟就强制放开，后面的消息正常开新一轮；不然会一直哑着。填 0 不兜底。默认 30' }, f.num('chat.turnTimeoutMinutes', { min: 0, max: 180 })),
    ]),

    more('跨会话回忆', [
      h(Row, { key: 'ob', label: '群聊摘要（主人私聊）', hint: '主人在私聊里可以接着问。机器人会参考同一账号、同一人格最近 24 小时在平台白名单群里发出的相关消息。明确问起群聊时也会查看所选群的近期摘要。' }, f.sw('group.ownerBrief.enabled')),
      h(Row, { key: 'ol', label: '每个群给几条摘要', hint: '越少越省上下文；最多 30 条' }, f.range('group.ownerBrief.lines', 1, 30, 1, (v) => v + ' 条')),
      h(Row, { key: 'og', label: '摘要只取哪些群', hint: '留空时，从该机器人最近 24 小时已记录的群与频道中选取。' }, h(OwnerBriefGroups, { draft, setDraft })),
      h(Row, { key: 'cr', label: '能不能看别的群', hint: '只读白名单里的群，一次最多 50 条，主人随时能看。开到「群里也行」后，ta在 A 群的回答全群都看得到；读到的内容也会留在这个会话里。' }, f.choices('group.crossRead', [{ value: 'off', label: '关', desc: '只看当前聊天' }, { value: 'private', label: '私聊可以', desc: '主人，以及私聊里问的人本身在那个群（默认）' }, { value: 'group', label: '群里也行', desc: '再加上群里问的人都在那个群' }])),
    ]),
    more('群管理与本机工具', [
      h(Row, { key: 'pc', label: '私聊里的 /群设置 指令', hint: '私聊发 /群设置 查看用法。直接执行，不经过模型；批量修改先预览，再确认。只控制 /群设置，不影响自然语言管理、/权限 或群内的 /quiet。' }, f.sw('group.privateCommandsEnabled', { title: '群设置指令总开关' })),
      h(Row, { key: 'ot', label: '群里的本机工具', hint: '默认关：群里ta只能聊天，没有任何电脑操作能力。「只有主人」＝主人在群里说话的那一轮ta才拿得到命令和文件工具。' },
        f.choices('group.ownerTools', [{ value: 'off', label: '谁都不行' }, { value: 'owner', label: '只有主人' }])),
      // 条件显隐：ownerTools 非 off 才出现群列表（保持原有依赖语义）
      draft.group.ownerTools && draft.group.ownerTools !== 'off'
        ? h(Row, { key: 'og2', label: '工具只在这些群生效', hint: '一行一个群号；留空 = 白名单里所有群都生效' }, f.list('group.ownerToolsGroups', { placeholder: '100200300' }))
        : null,
    ].filter(Boolean)),

    // 折叠 E：发文件明细（3 项）
    more('发文件', [
      h(Row, { key: 'fe', label: '允许发文件', hint: '关了之后ta不能发任何本机文件。' }, f.sw('files.enabled')),
      h(Row, { label: '接收聊天图片' }, f.sw('media.receiveImages')),
      h(Row, { label: '接收图片大小上限' }, f.num('media.maxImageMB', { min: 1, max: 64 }), h('span', { className: 'ab-muted' }, ' MB')),
      h(Row, { label: '单条消息最多接收' }, f.num('media.maxImages', { min: 1, max: 16 }), h('span', { className: 'ab-muted' }, ' 张图片')),
      h(Row, { key: 'd', label: '单个文件最大' }, f.num('files.maxMB', { min: 1, max: 2048 }), h('span', { className: 'ab-muted' }, ' MB')),
      h(Row, { key: 'dir', label: '额外允许的目录', hint: '一行一个完整路径。聊天工作区里的文件一直允许，不用写；留空 = 只能发工作区里的' }, f.list('files.dirs', { placeholder: 'D:\\Aurabot\\要发的文件' })),
      h(Row, { key: 'p', label: '图片按路径直发', hint: '网关和 NapCat 在同一台机器或共享挂载时，直接把路径交给网关，省掉读盘和 base64 膨胀；网关读不到会自动改用 base64。默认开。' }, f.sw('files.imageByPath')),
    ]),

    h(Card, { title: '群成员规则', collapsible: true }, h(MemberFilter, { draft, setDraft })),
  )
}

/** 群聊摘要的群多选（原 OwnerBrief 内联逻辑抽出，供「更多设置」复用） */

function OwnerBriefGroups({ draft, setDraft }) {
  const ob = draft.group.ownerBrief || { enabled: false, lines: 12, groups: [] }
  const groups = [...new Set<string>((draft.inboundAccess?.groups || []).map(rule => String(rule.id)))]
  const [info, setInfo] = useState(null)
  useEffect(() => { get('/permissions/groups').then((r) => { if (r.ok) setInfo(r) }).catch(() => {}) }, [])
  const nameOf = (gid) => {
    const g = ((info && info.groups) || []).find((x) => x.groupId === gid)
    return g && g.name && g.name !== gid ? g.name : ''
  }
  const on = (gid) => (ob.groups || []).includes(gid)
  const toggle = (gid) => setDraft(setPath(draft, 'group.ownerBrief.groups', on(gid) ? (ob.groups || []).filter((x) => x !== gid) : [...(ob.groups || []), gid]))
  return h('div', { className: 'ab-flex', style: { flexWrap: 'wrap' } }, groups.length
    ? groups.map((gid) => h('button', { key: gid, type: 'button', className: cx('ab-chip', on(gid) && 'on'), onClick: () => toggle(gid) },
      (on(gid) ? '✓ ' : '') + (nameOf(gid) || '群'), h('span', { className: 'n' }, gid)))
    : h('span', { className: 'ab-muted ab-small' }, '先在「会话限制 → 平台白名单」添加群或频道。'))
}

export { Access, usePermissionSave, PrivatePermissions, GroupPermissions, GlobalAccess, WhitelistLevel, CommandList, OwnerBrief, MemberFilter, GroupOverrides, Group, OwnerBriefGroups }
