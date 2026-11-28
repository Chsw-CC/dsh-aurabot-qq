import { useEffect, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn, Card, Row, Select, cx, h } from '../../core/ui/ui.ts'
import { SchemaField } from '../system/schema-field.ts'

const STATUS_TEXT: Record<string, string> = { online: '在线', offline: '离线', connecting: '连接中', registered: '已注册', error: '出错', waiting: '等待连接' }
const STATUS_DOT: Record<string, string> = { online: 'ok', connecting: 'warn', waiting: 'warn', error: 'err' }

interface Field { key: string; type: string; label?: string; hint?: string; hidden?: boolean; required?: boolean; default?: unknown }
interface Adapter { id: string; name: string; platforms: string[]; reusable: boolean; fields: Field[]; settings: Record<string, any> }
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
  const adapter: Adapter | undefined = adapters.find((a) => a.id === adapterId)
  const fixed = adapter && !adapter.platforms.includes('*') ? adapter.platforms : null
  const [platform, setPlatform] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [instance, setInstance] = useState('')
  const [settings, setSettings] = useState({} as Record<string, unknown>)
  const [state, setState] = useState(null as { instance: string; platform: string } | null)
  useEffect(() => {
    setPlatform(fixed ? fixed[0] : '')
    setSettings(adapter ? defaults(adapter.fields) : {})
    setState(null)
  }, [adapterId])
  if (!adapter) return h('div', { className: 'ab-muted ab-small' }, '还没装平台适配器。去「模块市场」装一个，比如 Telegram 或 OneBot。')
  const current = platform.trim()
  const existing = owners.find((o) => o.platform === current)
  const fields = adapter.fields.filter((f) => !f.hidden && f.key !== 'platform')
  const missing = fields.filter((f) => f.required && !String(settings[f.key] ?? '').trim()).map((f) => f.label || f.key)
  const submit = async () => {
    const r = await post('/panel/connect', { adapterId, platform: current, ownerId: ownerId.trim() || existing?.userId || '', instance: instance.trim(), settings })
    if (!r.ok) return toast(r.message || '没接上', 'err')
    setState({ instance: r.instance, platform: r.platform })
    toast('已保存，正在连接', 'ok')
    onDone()
  }
  return h('div', { className: 'ab-connect' },
    h(Row, { label: '平台', hint: '已安装的适配器' },
      h(Select, { value: adapterId, ariaLabel: '适配器', options: adapters.map((a) => ({ value: a.id, label: a.name })), onChange: setAdapterId })),
    fixed && fixed.length === 1 ? null : h(Row, { label: '平台标识', hint: fixed ? '这个适配器支持多个平台' : '这个适配器能接任意平台，填对端的平台名' },
      fixed
        ? h(Select, { value: platform, ariaLabel: '平台标识', options: fixed.map((p) => ({ value: p, label: p })), onChange: setPlatform })
        : h('input', { className: 'ab-input', 'aria-label': '平台标识', value: platform, placeholder: '例如 discord', onChange: (e) => setPlatform(e.target.value) })),
    h(Row, { label: '主人 ID', hint: existing ? '这个平台已有主人 ' + existing.userId + '，留空沿用' : '你在这个平台上的用户 ID' },
      h('input', { className: 'ab-input', 'aria-label': '主人 ID', value: ownerId, placeholder: existing?.userId || '', onChange: (e) => setOwnerId(e.target.value) })),
    adapter.reusable ? h(Row, { label: '实例名', hint: '同一平台接第二个号时填，留空为主实例' },
      h('input', { className: 'ab-input', 'aria-label': '实例名', value: instance, placeholder: 'second', onChange: (e) => setInstance(e.target.value) })) : null,
    fields.map((f) => h(Row, { key: f.key, label: f.label || f.key, hint: f.hint && f.hint !== f.label ? f.hint : undefined },
      h(SchemaField, { field: f, value: settings[f.key], saved: Boolean(adapter.settings?.[f.key + 'Set']), onChange: (v) => setSettings((s) => ({ ...s, [f.key]: v })) }))),
    h('div', { className: 'ab-flex', style: { marginTop: 12 } },
      h(Btn, { kind: 'primary', disabled: !current || (!ownerId.trim() && !existing) || missing.length > 0, onClick: submit }, '接入'),
      missing.length ? h('span', { className: 'ab-muted ab-small' }, '还差：' + missing.join('、')) : null),
    state ? h(LiveStatus, { key: state.instance, ...state }) : null)
}

function LiveStatus({ instance, platform }) {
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
  }, [instance])
  const status = row?.status || 'waiting'
  return h('div', { className: 'ab-note', role: 'status', style: { marginTop: 12 } },
    h('i', { className: cx('ab-dot', STATUS_DOT[status]) }), ' ', instance, ' · ', STATUS_TEXT[status] || status,
    row?.selfId ? ' · ' + row.selfId : '', row?.reason ? h('div', { className: 'ab-small ab-muted' }, row.reason) : null)
}

function BotList({ rows, toast, reload }) {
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
      row.status !== 'online' && row.instance ? h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect(row.instance) }, '重连') : null)),
    h('div', { className: 'ab-flex', style: { marginTop: 8 } },
      h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect() }, '全部重连'),
      h(Btn, { small: true, kind: 'ghost', onClick: async () => { const r = await get('/diagnose'); toast((r.items || []).map((i) => (i.ok ? '✓ ' : '✗ ') + i.label).join('　') || '诊断完成') } }, '诊断')))
}

/** 接入机器人：选平台 → 主人 ID → 适配器表单 → 实时状态。 */
export function ConnectBot({ toast }) {
  const { data, error, load } = useAdapters()
  return h(Card, { title: '接入机器人', desc: '还没有在线的机器人。选一个平台接进来，她就能开始聊天。' },
    error ? h('div', { className: 'ab-note err' }, error)
      : !data ? h('i', { className: 'ab-spin' })
        : h(ConnectForm, { adapters: data.adapters, owners: data.owners, toast, onDone: load }))
}

export function Bots({ toast }) {
  const { data, error, load } = useAdapters()
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '机器人' },
      error ? h('div', { className: 'ab-note err' }, error) : !data ? h('i', { className: 'ab-spin' }) : h(BotList, { rows: data.connections, toast, reload: load })),
    h(Card, { title: '接入机器人', desc: '选平台，填主人 ID 和适配器参数，保存后马上连接。' },
      data ? h(ConnectForm, { adapters: data.adapters, owners: data.owners, toast, onDone: load }) : null))
}
