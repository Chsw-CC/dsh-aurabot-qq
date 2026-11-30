import type { ReactNode } from 'react'
import React, { useState, useEffect, useRef } from './react.ts'
import { CSS } from './base-styles.ts'
import { get } from '../api/api.ts'
import { getPath, pct, setPath } from './format.ts'

function h(type, props?, ...children) {
  if ((type === 'textarea' || type === 'input' || type === 'select') && props && 'value' in props &&
      (props.value == null || props.value === '') && !props.checked) {
    props = { ...props, 'data-empty': true }
  }
  return React.createElement(type, props, ...children)
}

const cx = (...a) => a.filter(Boolean).join(' ')

function useStyle() {
  React.useLayoutEffect(() => {
    let sheet = document.getElementById('aurabot-style')
    if (!sheet) {
      sheet = document.createElement('style')
      sheet.id = 'aurabot-style'
      document.head.appendChild(sheet)
    }
    if (sheet.textContent !== CSS) sheet.textContent = CSS
  }, [CSS])
}

// ---------------- 基础控件 ----------------
// 两种写法都认：内置表单用 on，自己写的模块（panel.js）习惯按受控 input 写 checked。
// 只认 on 的时候，模块面板里的开关会永远显示「关」：on 是 undefined，点了也不变色，
// 看着就像点了没反应（dsh-image 的「用 DSH 已接入的模型生图」就是踩这个坑）。
// label 同理：模块面板习惯写 label，这里当 title 兜住，不至于丢失提示。
function Switch({ on, checked, onChange, disabled, title, label }: {
  on?: boolean; checked?: boolean; onChange: (value: boolean) => void; disabled?: boolean; title?: string; label?: string
}) {
  const value = on === undefined ? checked : on
  return h('button', { type: 'button', className: cx('ab-switch', value && 'on'), onClick: () => !disabled && onChange(!value), disabled, title: title || label, 'aria-label': title || label, role: 'switch', 'aria-checked': !!value })
}

function Row({ label, hint, children, className = '' }: {
  label: ReactNode; hint?: ReactNode; children?: ReactNode; className?: string
}) {
  return h('div', { className: cx('ab-row', className) }, h('div', { className: 'ab-label' }, h('b', null, label), hint ? h('small', null, hint) : null), h('div', { className: 'ab-ctl' }, children))
}

function FoldHeading({ title, icon, open, toggle, summary, right }) {
  return h('div', { className: 'ab-fold-heading' },
    h('h3', null, h('button', { type: 'button', className: 'ab-fold-trigger', 'aria-expanded': open, onClick: toggle },
      icon || null, h('span', null, title), summary ? h('small', null, summary) : null, h('i', { 'aria-hidden': true }))),
    right || null)
}

function Card({ title, desc, icon, extra = null, right = extra, children, className, collapsible, defaultOpen = true }: {
  title?: ReactNode; desc?: ReactNode; icon?: ReactNode; extra?: ReactNode; right?: ReactNode; children?: ReactNode
  className?: string; collapsible?: boolean; defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(!collapsible || defaultOpen)
  const head = !title ? null : collapsible
    ? h(FoldHeading, { title, icon, right, open, toggle: () => setOpen(v => !v) })
    : h('div', { className: 'ab-flex', style: { marginBottom: desc ? 0 : 10 } },
        h('h3', null, icon || null, title), h('div', { className: 'ab-spacer' }), right || null)
  return h('div', { className: cx('ab-card', className) }, head, desc && open ? h('p', { className: 'ab-desc' }, desc) : null, open ? children : null)
}

function Btn({ kind, small, onClick, disabled, children, title }: {
  kind?: string; small?: boolean; onClick?: () => void; disabled?: boolean; children?: ReactNode; title?: string
}) {
  const [busy, setBusy] = useState(false)
  return h('button', {
    type: 'button', title, className: cx('ab-btn', kind, small && 'sm'), disabled: disabled || busy,
    onClick: async () => { if (!onClick) return; setBusy(true); try { await onClick() } finally { setBusy(false) } },
  }, busy ? [h('i', { key: 's', className: 'ab-spin' }), ' 处理中'] : children)
}

/** 自定义下拉：替代系统自带的蓝白 select。options: [{value, label, desc?, group?}] */

let nextSelectId = 0

interface Choice<T> {
  value: T
  label: string
  optionLabel?: string
  desc?: string
  group?: string
}

function Select<T>({ value, options, onChange, placeholder, width, ariaLabel, compact = false, showIdentity = false }: {
  value: T; options: Choice<T>[]; onChange: (value: T) => void; placeholder?: string
  width?: string | number; ariaLabel?: string; compact?: boolean; showIdentity?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [act, setAct] = useState(-1)
  const ref = useRef(null)
  const pop = useRef(null)
  const listId = useRef(null)
  if (!listId.current) listId.current = 'ab-sel-list-' + (++nextSelectId)
  const cur = options.find((o) => o.value === value)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  React.useLayoutEffect(() => {
    if (!open || !pop.current) return
    const menu = pop.current
    menu.showPopover()
    const position = () => {
      const anchor = ref.current.getBoundingClientRect()
      const gutter = 8
      const viewport = document.documentElement.clientWidth
      menu.style.minWidth = Math.min(anchor.width, viewport - gutter * 2) + 'px'
      const width = menu.offsetWidth
      const left = Math.max(gutter, Math.min(anchor.left, viewport - width - gutter))
      const below = innerHeight - anchor.bottom - gutter
      const above = anchor.top - gutter
      const up = below < Math.min(menu.scrollHeight, 260) && above > below
      menu.style.left = left + 'px'
      menu.style.maxHeight = Math.max(32, Math.min(320, (up ? above : below) - 4)) + 'px'
      menu.style.top = (up ? anchor.top - menu.offsetHeight - 4 : anchor.bottom + 4) + 'px'
    }
    position()
    const reposition = (e) => { if (!menu.contains(e.target)) position() }
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', position)
    return () => { window.removeEventListener('scroll', reposition, true); window.removeEventListener('resize', position); menu.hidePopover() }
  }, [open, options.length])
  useEffect(() => { if (open) pop.current?.querySelector('.act')?.scrollIntoView({ block: 'nearest' }) }, [act, open])
  const pick = (o) => { onChange(o.value); setOpen(false) }
  const openAt = () => { setOpen(true); setAct(Math.max(0, options.indexOf(cur))) }
  const onKey = (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return openAt()
      setAct((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open && options[act]) pick(options[act])
      else openAt()
    }
  }
  let lastGroup = null
  const items = []
  options.forEach((o, i) => {
    if (o.group && o.group !== lastGroup) items.push(h('div', { key: 'g' + i, className: 'ab-sel-group' }, o.group))
    lastGroup = o.group || lastGroup
    items.push(h('div', { key: 'o' + i, id: listId.current + '-' + i, role: 'option', 'aria-selected': o.value === value, className: cx('ab-sel-opt', o.value === value && 'on', i === act && 'act'), onMouseEnter: () => setAct(i), onMouseDown: (e) => e.preventDefault(), onClick: () => pick(o) },
      h('span', { className: 'ck' }, o.value === value ? '✓' : ''),
      h('span', { className: 'tx' }, h('span', { className: 'ab-sel-label' }, o.optionLabel || o.label), o.desc ? h('span', { className: 'ds' }, o.desc) : null)))
  })
  return h('div', { className: cx('ab-sel', open && 'open', compact && 'ab-sel-compact'), ref, style: width ? { width, maxWidth: '100%' } : null, onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) } },
    h('button', { type: 'button', role: 'combobox', className: 'ab-sel-btn', 'data-empty': value == null || value === '' ? true : undefined, onClick: () => (open ? setOpen(false) : openAt()), onKeyDown: onKey, 'aria-label': ariaLabel, 'aria-haspopup': 'listbox', 'aria-expanded': open, 'aria-controls': open ? listId.current : undefined, 'aria-activedescendant': open && act >= 0 ? listId.current + '-' + act : undefined },
      showIdentity && cur?.desc
        ? h('span', { className: 'ab-selected-identity' }, h('b', null, cur.optionLabel || cur.label), h('small', null, cur.desc))
        : h('span', { className: 'v' }, cur ? cur.label : h('span', { className: 'ab-muted' }, placeholder || '请选择')),
      h('svg', { className: 'chev', width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }, h('path', { d: 'M3 4.5 6 7.5 9 4.5' }))),
    open ? h('div', { id: listId.current, ref: pop, popover: 'manual', className: 'ab-sel-pop', role: 'listbox', 'aria-label': ariaLabel }, items) : null)
}

/** 卡片式单选：选项少、需要解释时用。 */

function Choices({ value, options, onChange }) {
  return h('div', { className: 'ab-choices', role: 'radiogroup' }, options.map((o) => h('button', { key: o.value, type: 'button', role: 'radio', 'aria-checked': o.value === value, className: cx('ab-choice', o.value === value && 'on'), onClick: () => onChange(o.value) },
    h('b', null, o.icon || null, o.label), o.desc ? h('small', null, o.desc) : null)))
}


function FaceMapCard({ sources = [] }) {
  const [selected, setSelected] = useState('')
  const current = sources.find(row => row.route === selected) || sources[0]
  const source = current?.route
  const [data, setData] = useState(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [copied, setCopied] = useState('')
  useEffect(() => {
    let alive = true
    setData(null)
    if (!source) return
    get(source)
      .then((r) => { if (alive && r && r.ok !== false) setData(r) })
      .catch(() => {})
    return () => { alive = false }
  }, [source])
  if (!source) return null
  const faces = data ? data.faces || [] : []
  const emojis = data ? data.emojis || [] : []
  const all = [
    ...faces.map((x) => ({ image: x.image, kind: 'face', name: String(x.name), id: String(x.id), label: String(x.name) })),
    ...emojis.map((x) => ({ kind: 'emoji', name: String(x.name), id: String(x.id), label: x.char + ' ' + x.name })),
  ]
  const key = String(q || '').trim().toLowerCase()
  const rows = all.filter((x) => (kind === 'all' || x.kind === kind) &&
    (!key || x.name.toLowerCase().includes(key) || x.id.includes(key) || x.label.toLowerCase().includes(key)))
  const copy = (x) => {
    try { navigator.clipboard.writeText(x.id) } catch (e) {}
    setCopied(x.id)
    setTimeout(() => setCopied(''), 1200)
  }
  return h(Card, {
    title: '可用映射' + (all.length ? '（' + all.length + ' 条）' : ''),
    desc: '来自 ' + current.platform + ' · ' + current.label + '。点一行复制表情编号。',
    right: sources.length > 1 ? h(Select, { value: source, options: sources.map(x => ({ value: x.route, label: x.label })), onChange: setSelected }) : null,
  },
    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' } },
      h(Seg, {
        value: kind,
        options: [
          { value: 'all', label: '全部' },
          { value: 'face', label: '平台表情 ' + faces.length },
          { value: 'emoji', label: 'emoji ' + emojis.length },
        ],
        onChange: setKind,
      }),
      h('input', {
        className: 'ab-input sm',
        placeholder: '搜名字或编号',
        value: q,
        onChange: (e) => setQ(e.target.value),
        style: { width: 180 },
      }),
      copied ? h('span', { className: 'ab-small', style: { color: 'var(--ab-ok)' } }, '已复制 ' + copied) : null),
    data === null
      ? h('div', { className: 'ab-muted ab-small' }, '正在读表情目录…')
      : rows.length === 0
        ? h('div', { className: 'ab-muted ab-small' }, '没有匹配的')
        : h('div', { className: 'ab-face-map' },
            rows.map((x) => h('button', {
              key: x.kind + x.id,
              type: 'button',
              title: x.name + ' · 复制 ' + x.id,
              onClick: () => copy(x),
              style: { display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', font: 'inherit', fontSize: 12, padding: '4px 8px', borderRadius: 6, border: '1px solid rgba(127,127,127,.22)', background: 'rgba(127,127,127,.06)', color: 'inherit', cursor: 'pointer', textAlign: 'left' },
            },
              h('span', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                x.kind === 'face' && x.image
                  ? h('img', {
                      src: x.image, alt: '', width: 18, height: 18, loading: 'lazy',
                      style: { flex: '0 0 auto', width: 18, height: 18, objectFit: 'contain' },
                      onError: (e) => { e.currentTarget.style.visibility = 'hidden' },
                    })
                  : null,
                h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, x.kind === 'emoji' ? x.label : x.name)),
              h('span', { style: { fontFamily: 'ui-monospace, Consolas, monospace', opacity: 0.75, whiteSpace: 'nowrap', flexShrink: 0 } }, x.id)))),
  )
}

/** 滑块 + 数值，比纯数字框直观。 */

function Range({ value, min, max, step, onChange, fmt }: {
  value: number; min: number; max: number; step?: number; onChange(value: number): void; fmt?(value: number): ReactNode
}) {
  return h('div', { className: 'ab-range' },
    h('input', { type: 'range', min, max, step: step || 1, value: value ?? min, onChange: (e) => onChange(Number(e.target.value)) }),
    h('span', { className: 'val' }, fmt ? fmt(value) : value))
}

function Seg<T>({ value, options, onChange, disabled }: {
  value: T; options: Choice<T>[]; onChange: (value: T) => void; disabled?: boolean
}) {
  return h('div', { className: 'ab-seg' + (disabled ? ' off' : '') }, options.map((o) => h('button', { key: o.value, type: 'button', className: value === o.value ? 'on' : '', disabled: !!disabled, onClick: () => { if (!disabled) onChange(o.value) } }, o.label)))
}

function Empty({ icon, text }: { icon?: ReactNode; text: ReactNode }) {
  return h('div', { className: 'ab-empty' }, h('div', { className: 'big' }, icon || '🐋'), text)
}

/** 一行一个的列表框：输入时保留原文（含正在敲的空行），只把解析结果交给草稿。 */

function ListArea({ value, onChange, placeholder, numbers }) {
  const parse = (t) => t.split(numbers ? /[\n,，;；\s]+/ : /[\n,，;；]+/).map((s) => s.trim()).filter(Boolean)
  const [text, setText] = useState(value.join('\n'))
  // 外面改了（保存、撤销、重新载入）而且和框里内容对不上时才覆盖
  useEffect(() => { if (parse(text).join('\n') !== value.join('\n')) setText(value.join('\n')) }, [value.join('\n')])
  return h('textarea', { className: 'ab-textarea', style: { minHeight: 60 }, placeholder, value: text,
    onChange: (e) => { setText(e.target.value); onChange(parse(e.target.value)) },
    onBlur: () => setText(parse(text).join('\n')) })
}

// 绑定到草稿配置的控件
// 字段构造器：每个方法都是「key 必填、其余可选」的松散签名，调用点按需给参数。
// 显式标 any，别让 TS 把 (path, props) 推成「两个都必须给」。
export const FieldDefaults = React.createContext({})

export function ResetValue({ label, onReset, children, modified = true }) {
  return h('div', { className: 'ab-setting-actions' }, children,
    modified && h('button', { type: 'button', className: 'ab-field-reset', title: '恢复默认值',
      'aria-label': label + ' · 恢复默认值', onClick: onReset }, '↺'))
}

export function BoundField({ path, draft, setDraft, children }) {
  const defaults = React.useContext(FieldDefaults)
  const value = getPath(defaults, path)
  if (value === undefined) return children
  const reset = () => setDraft(setPath(draft, path, getPath(draft, path + 'Set') === true && value === '' ? null : structuredClone(value)))
  return h(ResetValue, { label: path, onReset: reset, modified: getPath(draft, path + 'Set') === true || JSON.stringify(getPath(draft, path)) !== JSON.stringify(value) }, children)
}

function useField(draft, setDraft): any {
  const controls = {
    sw: (path, extra) => h(Switch, { on: !!getPath(draft, path), onChange: (v) => setDraft(setPath(draft, path, v)), ...(extra || {}) }),
    text: (path, props) => h('input', { id: props?.id, className: cx('ab-input', props && props.size), value: getPath(draft, path) ?? '', placeholder: props && props.placeholder, type: (props && props.type) || 'text', onChange: (e) => setDraft(setPath(draft, path, e.target.value)) }),
    area: (path, props) => h('textarea', { className: cx('ab-input', props && props.size), rows: (props && props.rows) || 3, spellCheck: false, style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.5, resize: 'vertical' }, value: getPath(draft, path) ?? '', placeholder: props && props.placeholder, onChange: (e) => setDraft(setPath(draft, path, e.target.value)) }),
    num: (path, props) => h('input', { className: 'ab-input sm', type: 'number', min: props && props.min, max: props && props.max, step: (props && props.step) || 1, value: getPath(draft, path) ?? '', onChange: (e) => setDraft(setPath(draft, path, e.target.value === '' ? '' : Number(e.target.value))) }),
    percent: (path) => h(Range, { min: 0, max: 100, value: pct(getPath(draft, path)), onChange: (v) => setDraft(setPath(draft, path, v / 100)), fmt: (v) => v + '%' }),
    range: (path, min, max, step, fmt) => h(Range, { min, max, step, value: getPath(draft, path), onChange: v => setDraft(setPath(draft, path, v)), fmt }),
    list: (path, props) => h(ListArea, { value: getPath(draft, path) || [], placeholder: props && props.placeholder, numbers: props && props.numbers, onChange: (v) => setDraft(setPath(draft, path, v)) }),
    select: (path, options, props) => h(Select, { value: getPath(draft, path) ?? '', options, onChange: (v) => setDraft(setPath(draft, path, v)), ...(props || {}) }),
    choices: (path, options) => h(Choices, { value: getPath(draft, path), options, onChange: (v) => setDraft(setPath(draft, path, v)) }),
  }
  return Object.fromEntries(Object.entries(controls).map(([name, render]) => [name,
    (path, ...args) => h(BoundField, { path, draft, setDraft }, Reflect.apply(render, undefined, [path, ...args]))]))
}

function Fold({ title, summary = null, icon, children, defaultOpen = true, right = null }) {
  const [open, setOpen] = useState(!!defaultOpen)
  return h('div', { className: 'ab-card' },
    h(FoldHeading, { title, icon, summary, right, open, toggle: () => setOpen(v => !v) }),
    open ? h('div', { style: { marginTop: 12 } }, children) : null)
}

/**
 * 联想预览：输一句 → 走真正的 recall 路径 → 看见「直接命中 / 第几跳 / 从谁联想过来 / 分数打了几折」。
 * 面板「翻一翻」用的是 list()，不经过联想扩散，所以那边看不到跳数，才单独做这个小面板。
 * 后端用 shown:false 调用，预览不会把记忆算成「想起过」（不会偷偷加深）。
 */

function usePersisted(key, initial) {
  const full = 'aurabot.pref.' + key
  const [v, setV] = useState(() => {
    try {
      const raw = localStorage.getItem(full)
      if (raw === null) return initial
      const parsed = JSON.parse(raw)
      // 类型要和初值一致，否则旧的脏值会让界面崩
      return typeof parsed === typeof initial ? parsed : initial
    } catch (e) { return initial }
  })
  useEffect(() => {
    try { localStorage.setItem(full, JSON.stringify(v)) } catch (e) {}
  }, [v])
  return [v, setV]
}

/**
 * 记忆星图面板。
 * 渲染走 smDraw（原版算法）；这里只负责状态、交互和侧栏清单。
 */

export { h, cx, CSS, useStyle, Switch, Row, Card, Btn, nextSelectId, Select, Choices, FaceMapCard, Range, Seg, Empty, ListArea, useField, Fold, usePersisted }
