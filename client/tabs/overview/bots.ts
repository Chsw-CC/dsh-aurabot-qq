import { useEffect, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn, Card, Row, Select, cx, h } from '../../core/ui/ui.ts'
import { SchemaField } from '../system/schema-field.ts'

const STATUS_TEXT: Record<string, string> = { online: '在线', offline: '离线', connecting: '连接中', registered: '已注册', error: '出错', waiting: '等待连接' }
const STATUS_DOT: Record<string, string> = { online: 'ok', connecting: 'warn', waiting: 'warn', error: 'err' }

interface Field { key: string; type: string; label?: string; hint?: string; hidden?: boolean; required?: boolean; default?: unknown }
interface Adapter { id: string; name: string; platforms: string[]; reusable: boolean; needsLoad?: boolean; fields: Field[]; settings: Record<string, any> }
interface Connection { instance: string; platform: string; id: string; selfId: string; status: string; reason?: string }

const defaults = (fields: Field[]) => Object.fromEntries(fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default]))

function useAdapters() {
  const [data, setData] = useState(null as { adapters: Adapter[]; connections: Connection[]; owners: any[] } | null)
  const [error, setError] = useState('')
  const load = async () => {
    const r = await get('/panel/adapters')
    if (r.ok === false) return setError(String(r.message || '读不到适配器列表'))
    setError('')
    setData({ adapters: r.adapters || [], connections: r.connections || [], owners: r.owners || [] })
  }
  useEffect(() => {
    load()
    const timer = setInterval(load, 4000)
    return () => clearInterval(timer)
  }, [])
  return { data, error, load }
}

function ConnectForm({ adapters, owners, toast, onDone }) {
  const [adapterId, setAdapterId] = useState(adapters[0]?.id || '')
  const listed: Adapter | undefined = adapters.find(a => a.id === adapterId)
  const [resolved, setResolved] = useState(null as Adapter | null)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const adapter = listed?.needsLoad ? resolved?.id === adapterId ? resolved : undefined : listed
  useEffect(() => {
    let active = true
    setFailure('')
    if (listed?.needsLoad) post('/panel/adapter-form', { adapterId }).then(r => {
      if (!active) return
      if (r.ok) setResolved(r.adapter)
      else setFailure(r.message || '无法读取登录参数')
    })
    return () => { active = false }
  }, [adapterId, listed?.needsLoad])
  const fixed = adapter && !adapter.platforms.includes('*') ? adapter.platforms : null
  const [platform, setPlatform] = useState('')
  const [instance, setInstance] = useState('')
  const [settings, setSettings] = useState({} as Record<string, unknown>)
  const [state, setState] = useState(null as { instance: string; platform: string } | null)
  useEffect(() => {
    setPlatform(fixed ? fixed[0] : '')
    setSettings(adapter ? defaults(adapter.fields) : {})
    setState(null)
  }, [adapterId, adapter?.id])
  if (listed && !adapter) return h('div', { role: 'status' }, failure || '正在读取适配器…')
  if (!adapter) return h('div', { className: 'ab-muted ab-small' }, '还没装平台适配器。去「模块市场」装一个，比如 Telegram 或 OneBot。')
  const current = platform.trim()
  const fields = adapter.fields.filter((f) => !f.hidden && f.key !== 'platform')
  const missing = fields.filter((f) => f.required && !String(settings[f.key] ?? '').trim()).map((f) => f.label || f.key)
  const submit = async () => {
    if (busy) return
    setBusy(true)
    const r = await post('/panel/connect', { adapterId, platform: current, newAccount: true, instance: instance.trim(), settings })
    setBusy(false)
    if (!r.ok) return toast(r.message || '没接上', 'err')
    setState({ instance: r.instance, platform: r.platform })
    toast('已保存，正在连接', 'ok')
    setInstance('')
    setSettings(defaults(adapter.fields))
    onDone()
  }
  if (state) return h('div', { className: 'ab-grid' }, h(LiveStatus, { ...state, owners, toast, reload: onDone }), h(Btn, { small: true, onClick: () => setState(null) }, '继续添加账号'))
  return h('div', { className: 'ab-connect' },
    h(Row, { label: '平台', hint: '已安装的适配器' },
      h(Select, { value: adapterId, ariaLabel: '适配器', options: adapters.map((a) => ({ value: a.id, label: a.name })), onChange: setAdapterId })),
    fixed && fixed.length === 1 ? null : h(Row, { label: '平台标识', hint: fixed ? '这个适配器支持多个平台' : '这个适配器能接任意平台，填对端的平台名' },
      fixed
        ? h(Select, { value: platform, ariaLabel: '平台标识', options: fixed.map((p) => ({ value: p, label: p })), onChange: setPlatform })
        : h('input', { className: 'ab-input', 'aria-label': '平台标识', value: platform, placeholder: '例如 discord', onChange: (e) => setPlatform(e.target.value) })),
    adapter.reusable ? h(Row, { label: '实例名', hint: '选填；同一适配器可添加多个账号，留空自动命名' },
      h('input', { className: 'ab-input', 'aria-label': '实例名', value: instance, placeholder: 'second', onChange: (e) => setInstance(e.target.value) })) : null,
    fields.map((f) => h(Row, { key: f.key, label: f.label || f.key, hint: f.hint && f.hint !== f.label ? f.hint : undefined },
      h(SchemaField, { field: f, value: settings[f.key], saved: false, onChange: (v) => setSettings((s) => ({ ...s, [f.key]: v })) }))),
    h('div', { className: 'ab-flex', style: { marginTop: 12 } },
      h(Btn, { kind: 'primary', disabled: busy || !current || missing.length > 0, onClick: submit }, busy ? '正在添加…' : '添加机器人'),
      missing.length ? h('span', { className: 'ab-muted ab-small' }, '还差：' + missing.join('、')) : null))
}

function LiveStatus({ instance, platform, owners, toast, reload }) {
  const [row, setRow] = useState(null as Connection | null)
  useEffect(() => {
    let stop = false
    const poll = async () => {
      const r = await get('/panel/connections')
      if (!stop) setRow((r.connections || []).find((c) => c.instance === instance && (!c.platform || c.platform === platform)) || null)
    }
    poll()
    const timer = setInterval(poll, 1500)
    return () => { stop = true; clearInterval(timer) }
  }, [instance, platform])
  const status = row?.status || 'waiting'
  return h('div', { className: 'ab-note', role: 'status', style: { marginTop: 12 } },
    h('i', { className: cx('ab-dot', STATUS_DOT[status]) }), ' ', instance, ' · ', STATUS_TEXT[status] || status,
    row?.selfId ? ' · ' + row.selfId : '', row?.reason ? h('div', { className: 'ab-small ab-muted' }, row.reason) : null,
    row?.status === 'online' ? h(BindOwner, { row, owners, toast, reload }) : null)
}

function BindOwner({ row, owners, toast, reload }) {
  const [owner, setOwner] = useState('')
  const [busy, setBusy] = useState(false)
  const current = owners.filter(o => o.platform === row.platform && (!o.botId || o.botId === row.id))
  if (current.length) return h('span', { className: 'ab-small ab-muted' }, '主人 · ' + current.map(o => o.userId).join('、'))
  const bind = async () => {
    setBusy(true)
    const r = await post('/panel/connect/owner', { instance: row.instance, platform: row.platform, botId: row.id, ownerId: owner.trim() })
    if (r.ok) await reload()
    setBusy(false)
    toast(r.ok ? '已绑定主人' : r.message, r.ok ? 'ok' : 'err')
  }
  return h('div', { className: 'ab-flex' },
    h('input', { className: 'ab-input', 'aria-label': '主人 ID', placeholder: '在此平台上的主人 ID', value: owner, onChange: e => setOwner(e.target.value) }),
    h(Btn, { small: true, disabled: busy || !owner.trim(), onClick: bind }, busy ? '绑定中…' : '绑定主人'))
}

export function AccountCards({ rows, go, right }) {
  return h('section', { className: 'ab-accounts', 'aria-label': '机器人账号' },
    h('header', null, h('h2', null, '机器人账号'), right),
    rows.length ? h('div', { className: 'ab-account-grid' }, rows.map(row => {
      const name = row.nickname || row.selfId || row.instanceId || row.platform
      return h('button', { type: 'button', className: 'ab-account', key: JSON.stringify([row.instanceId, row.platform, row.id]), onClick: () => go('bots') },
        h('span', { className: 'ab-account-avatar' }, Array.from(name)[0],
          row.avatar && h('img', { key: row.avatar, src: row.avatar, alt: '', referrerPolicy: 'no-referrer', onError: e => { e.currentTarget.hidden = true } })),
        h('span', { className: 'ab-account-name' }, h('b', null, name), h('small', null, [row.platform, row.selfId || row.instanceId].filter(Boolean).join(' · '))),
        h('span', { className: 'ab-account-status' }, h('i', { className: cx('ab-dot', STATUS_DOT[row.status]) }), STATUS_TEXT[row.status] || row.status))
    })) : h(Btn, { small: true, onClick: () => go('bots') }, '添加第一个机器人'))
}

function BotList({ rows, owners, toast, reload }) {
  const reconnect = async (instance?: string) => { const r = await post('/bots/reconnect', instance ? { instance } : {}); toast(r.message, r.ok ? 'ok' : 'err'); reload() }
  if (!rows.length) return h('div', { className: 'ab-muted ab-small' }, '还没有机器人。')
  return h('div', { className: 'ab-list' },
    rows.map((row) => h('div', { key: row.instance + ':' + row.platform + ':' + row.id, className: 'ab-list-row' },
      h('i', { className: cx('ab-dot', STATUS_DOT[row.status]) }),
      h('div', { className: 'ab-list-main' },
        h('b', null, row.platform || '未知平台'),
        h('span', { className: 'ab-muted ab-small' }, [row.selfId || '未登录', row.instance].filter(Boolean).join(' · ')),
        row.reason ? h('span', { className: 'ab-small', style: { color: 'var(--ab-err)' } }, row.reason) : null),
      h('span', { className: 'ab-small' }, STATUS_TEXT[row.status] || row.status),
      row.status === 'online' && row.instance !== 'sandbox' ? h(BindOwner, { row, owners, toast, reload }) : null,
      row.status !== 'online' && row.instance ? h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect(row.instance) }, '重连') : null)),
    h('div', { className: 'ab-flex', style: { marginTop: 8 } },
      h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect() }, '全部重连'),
      h(Btn, { small: true, kind: 'ghost', onClick: async () => { const r = await get('/diagnose'); toast((r.items || []).map((i) => (i.ok ? '✓ ' : '✗ ') + i.label).join('　') || '诊断完成') } }, '诊断')))
}

export function Bots({ toast }) {
  const [adding, setAdding] = useState(false)
  const { data, error, load } = useAdapters()
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '机器人账号', right: h(Btn, { kind: 'primary', onClick: () => setAdding(!adding) }, adding ? '收起' : '添加机器人') },
      error ? h('div', { className: 'ab-note err' }, error) : !data ? h('i', { className: 'ab-spin' }) : h(BotList, { rows: data.connections, owners: data.owners, toast, reload: load })),
    adding ? h(Card, { title: '添加平台账号', desc: '选择已安装的适配器，填写登录参数。机器人上线后即可绑定主人。' },
      data ? h(ConnectForm, { adapters: data.adapters, owners: data.owners, toast, onDone: load }) : null) : null)
}
