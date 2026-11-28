import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn, Card, Row, Select, cx, h } from '../../core/ui/ui.ts'
import { SchemaField, fieldVisible } from '../system/schema-field.ts'

import { AccountIdentity, STATUS_DOT, STATUS_TEXT } from '../../core/ui/bot-account.ts'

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

function ConnectForm({ adapters, owners, toast, onDone, masterOn, go }) {
  const adapterId = adapters[0]?.id || ''
  const adapter: Adapter | undefined = adapters.find(a => a.id === adapterId)
  const [busy, setBusy] = useState(false)
  const fixed = adapter && !adapter.platforms.includes('*') ? adapter.platforms : null
  const [platform, setPlatform] = useState('')
  const [settings, setSettings] = useState({} as Record<string, unknown>)
  useEffect(() => {
    setPlatform(fixed ? fixed[0] : '')
    setSettings(adapter ? defaults(adapter.fields) : {})
  }, [adapterId, adapter?.id])
  if (!adapter) return h('div', { className: 'ab-muted ab-small' }, '还没装平台适配器。去「模块市场」装一个，比如 Telegram 或 OneBot。')
  const current = platform.trim()
  const fields = adapter.fields.filter((f) => fieldVisible(f, settings) && f.key !== 'platform')
  const missing = fields.filter((f) => f.required && !String(settings[f.key] ?? '').trim()).map((f) => f.label || f.key)
  if (!current) missing.unshift('平台标识')
  const submit = async () => {
    if (busy) return
    setBusy(true)
    const r = await post('/panel/connect', { adapterId, platform: current, newAccount: true, settings })
    setBusy(false)
    if (!r.ok) return toast(r.message || '没接上', 'err')
    await onDone()
    go('ext:' + r.instance)
    toast(masterOn ? '已保存，正在连接' : '账号已保存，开启机器人总开关后连接', 'ok')

  }
  return h('div', { className: 'ab-connect ab-schema-form' },
    fixed && fixed.length === 1 ? null : h(Row, { label: '平台标识', hint: fixed ? '这个适配器支持多个平台' : '这个适配器能接任意平台，填对端的平台名' },
      fixed
        ? h(Select, { value: platform, ariaLabel: '平台标识', options: fixed.map((p) => ({ value: p, label: p })), onChange: setPlatform })
        : h('input', { className: 'ab-input', 'aria-label': '平台标识', value: platform, placeholder: '例如 discord', onChange: (e) => setPlatform(e.target.value) })),
    fields.map((f) => h(Row, { key: f.key, label: f.label || f.key, hint: f.hint && f.hint !== f.label ? f.hint : undefined },
      h(SchemaField, { field: f, value: settings[f.key], saved: false, onChange: (v) => setSettings((s) => ({ ...s, [f.key]: v })) }))),
    h('div', { className: 'ab-flex', style: { marginTop: 12 } },
      h(Btn, { kind: 'primary', disabled: busy || !current || missing.length > 0, onClick: submit }, busy ? '正在添加…' : '添加机器人'),
      missing.length ? h('span', { className: 'ab-muted ab-small' }, '还差：' + missing.join('、')) : null))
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
      const status = row.stage === 'disabled' ? 'disabled' : row.status
      return h('button', { type: 'button', className: 'ab-account', key: JSON.stringify([row.instanceId, row.platform, row.id]), onClick: () => go('bots') },
        h(AccountIdentity, { row, rows }),
        h('span', { className: 'ab-account-status' }, h('i', { className: cx('ab-dot', STATUS_DOT[status]) }), STATUS_TEXT[status] || status))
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
      h(Btn, { small: true, kind: 'danger', onClick: async () => {
        if (!window.confirm('删除机器人 ' + row.instance + ' 并断开该连接？')) return
        const result = await post('/panel/connect/remove', { instance: row.instance })
        toast(result.ok ? '机器人已移除' : result.message, result.ok ? 'ok' : 'err')
        if (result.ok) await reload()
      } }, '删除机器人'),
      row.status !== 'online' && row.instance ? h(Btn, { small: true, kind: 'ghost', onClick: () => reconnect(row.instance) }, '重连') : null)))
}

function AddBotDialog({ data, st, go, toast, reload, close }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return h('dialog', { className: 'ab-add-bot', ref: dialog, 'aria-labelledby': 'ab-add-bot-title', onClose: close,
    onClick: e => { if (e.target === dialog.current) { const r = dialog.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.current.close() } } },
    h('header', null, h('h2', { id: 'ab-add-bot-title' }, '请选择对应的适配器'), h(Btn, { small: true, kind: 'ghost', onClick: () => dialog.current.close() }, '关闭')),
    h('div', { className: 'ab-grid' }, data.adapters.map(adapter => h(Btn, { key: adapter.id, onClick: () => {
      dialog.current.close(); go('new-bot:' + adapter.id)
    } }, adapter.name))))
}

export function NewBot({ st, go, toast, reloadAccounts, adapterId }) {
  const { data, error } = useAdapters()
  return h(Card, { title: '连接参数' }, data ? h(ConnectForm, {
    adapters: data.adapters.filter(adapter => adapter.id === adapterId), owners: data.owners,
    masterOn: st.config.enabled, go, toast, onDone: reloadAccounts,
  }) : error || '正在读取适配器配置…')

}

export function Bots({ toast, st, go, reloadAccounts }) {
  const [adding, setAdding] = useState(false)
  const { data, error, load } = useAdapters()
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '机器人账号', right: h(Btn, { kind: 'primary', disabled: !data, onClick: () => setAdding(true) }, '添加机器人') },
      error ? h('div', { className: 'ab-note err' }, error) : !data ? h('i', { className: 'ab-spin' }) : h(BotList, { rows: data.connections.filter(row => row.platform !== 'sandbox' && row.instance.split('@')[0] !== 'sandbox'), owners: data.owners, toast, reload: async () => { await load(); await reloadAccounts() } })),
    adding && data ? h(AddBotDialog, { data, st, go, toast, reload: load, close: () => setAdding(false) }) : null)
}
