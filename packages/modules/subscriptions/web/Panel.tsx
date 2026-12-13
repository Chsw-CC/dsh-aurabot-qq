import React, { useEffect, useRef, useState } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import styles from './panel.css'

type Route = { targets: string[]; mode: 'all' | 'one'; chance: number }
type Target = {
  seenIn?: string[]
  key: string
  name: string
  id: string
  platform: string
  botId: string
  selfId: string
  online: boolean
  type: 'private' | 'group' | 'channel'
}
type Point = { x: number; y: number }
type Feature = {
  id: string
  name: string
  description?: string
  identity?: string
  revision: number
  bindingRevision?: string
  custom: boolean
  routes: Route[]
}
type Source = { plugin: string; name: string; emptyHint?: string; features: Feature[] }
const moduleId = (s: Source) => s.plugin.split('@')[0]
const types = { group: '群聊', private: '私聊', channel: '频道' }
const path = '/subscriptions/board'
const icons = {
  refresh: 'M20 10a8 8 0 1 0-2 7 M20 4v6h-6',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  feed: 'M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M5 17a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  one: 'M3 6h3c6 0 6 12 12 12h3M18 15l3 3-3 3M3 18h3c2 0 3-2 4-3M14 9c1-2 2-3 4-3h3M18 3l3 3-3 3',
  all: 'M3 12h17M16 8l4 4-4 4M4 12l6-8h8M4 12l6 8h8',
  settings:
    'M4 7h4m4 0h8M4 17h8m4 0h4M8 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M12 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  group:
    'M8 12a4 4 0 1 1 .1 0M2 21v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 5 5v1',
  private: 'M12 12a4 4 0 1 1 .1 0M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2',
  channel: 'M4 9h16M3 15h16M10 3 7 21M17 3l-3 18',
  check: 'M4 12l5 5L20 6',
  search: 'M11 18a7 7 0 1 1 .1 0M16 16l5 5',
  edit: 'M5 15 16 4l4 4L9 19l-5 1zM14 6l4 4',
}
function Icon({ id }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[id]} />
    </svg>
  )
}
const empty = (): Route => ({ targets: [], mode: 'all', chance: 100 })
function targetLabel(t: Target) {
  return t.name && t.name !== t.id ? t.name + '（' + t.id + '）' : t.id
}

function TargetName({ target }: { target: Target }) {
  return (
    <span className="sp-name" title={targetLabel(target)}>
      <b>{target.name || target.id}</b>
      {target.name && target.name !== target.id && <small>（{target.id}）</small>}
    </span>
  )
}

function Editor({
  initial,
  targets,
  onClose,
  onSave,
  onDelete,
  busy,
  error,
  feature,
}: {
  initial: Route
  targets: Target[]
  onClose: () => void
  onSave: (r: Route) => void
  onDelete?: () => void
  busy: boolean
  error: string
  feature: string
}) {
  const ref = useRef(null)
  const [route, set] = useState(initial)
  const [term, search] = useState('')
  const [filter, choose] = useState('')
  const [remove, confirm] = useState(false)
  const selected = new Set<string>(route.targets)
  const rows = targets.filter(
    (t) =>
      (!filter || t.type === filter) &&
      [t.name, t.id, t.botId, t.platform, t.selfId, ...(t.seenIn || [])]
        .join(' ')
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  )
  const missing = route.targets.filter((k) => !targets.some((t) => t.key === k))
  const all = rows.length && rows.every((t) => selected.has(t.key))
  const toggle = (keys: string[], add: boolean) => {
    for (const k of keys)
      if (add) selected.add(k)
      else selected.delete(k)
    set({ ...route, targets: [...selected] })
  }
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sp-edit"
      aria-label="编辑投递"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="sp-line">
        <strong>
          {feature} · {onDelete ? '编辑投递' : '新增投递'}
        </strong>
        <button aria-label="关闭" disabled={busy} onClick={onClose}>
          <Icon id="close" />
        </button>
      </div>
      <div className="sp-muted">只调整当前来源的投递范围，其他来源的连线不变。</div>
      <div className="sp-options">
        {['all', 'one'].map((mode) => (
          <button
            key={mode}
            aria-pressed={route.mode === mode}
            onClick={() => set({ ...route, mode })}
          >
            <Icon id={mode} />
            {mode === 'all' ? '逐个发送' : '随机选一个'}
          </button>
        ))}
      </div>
      <label className="sp-line">
        触发概率
        <input
          aria-label="触发概率"
          type="range"
          min="1"
          max="100"
          value={route.chance}
          onChange={(e) => set({ ...route, chance: Number(e.target.value) })}
        />
        <b>{route.chance}%</b>
      </label>
      <div className="sp-muted">
        {route.chance === 100 ? '每次更新都' : '每次更新有 ' + route.chance + '% 的机会'}
        {route.mode === 'all' ? '发送给所选的每个目标。' : '从所选目标中抽取一个发送。'}
      </div>
      <div className="sp-search">
        <Icon id="search" />
        <input
          type="search"
          aria-label="搜索白名单"
          placeholder="搜索名称、账号、平台或 ID"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="sp-line sp-filter">
        {['', 'group', 'channel', 'private'].map((k) => (
          <button key={k} aria-pressed={filter === k} onClick={() => choose(k)}>
            {types[k] || '全部'}
          </button>
        ))}
        <button
          disabled={!rows.length}
          onClick={() =>
            toggle(
              rows.map((t) => t.key),
              !all,
            )
          }
        >
          {all ? '取消全选' : '全选'} {rows.length}
        </button>
      </div>
      {missing.length > 0 && (
        <button className="sp-warn" onClick={() => toggle(missing, false)}>
          移除 {missing.length} 个失效目标
        </button>
      )}
      <div className="sp-list">
        {rows.map((t) => (
          <label key={t.key}>
            <input
              type="checkbox"
              checked={selected.has(t.key)}
              onChange={(e) => toggle([t.key], e.target.checked)}
            />
            <Icon id={t.type} />
            <span>
              <TargetName target={t} />
              <small>
                {types[t.type]} · {t.platform} / {t.botId} · {t.selfId}
              </small>
              {!!t.seenIn?.length && (
                <small>
                  曾在 {t.seenIn.slice(0, 2).join('、')}
                  {t.seenIn.length > 2 ? ' 等会话' : ''} 发言
                </small>
              )}
            </span>
            {!t.online && <small>离线</small>}
          </label>
        ))}
        {!rows.length && (
          <div className="sp-empty">
            {targets.length ? '没有匹配的白名单目标' : '请先连接机器人并在访问控制中添加白名单。'}
          </div>
        )}
      </div>
      {error && (
        <div className="sp-warn" role="alert">
          {error}
        </div>
      )}
      <div className="sp-line sp-footer">
        {onDelete && (
          <button
            className="sp-warn"
            disabled={busy}
            onClick={() => (remove ? onDelete() : confirm(true))}
          >
            {remove ? '确认删除' : '删除连线'}
          </button>
        )}
        <small>已选 {selected.size}</small>
        <button
          className="sp-main"
          disabled={busy || !selected.size || !!missing.length}
          onClick={() => onSave(route)}
        >
          {busy ? '保存中…' : '保存连线'}
        </button>
      </div>
    </dialog>
  )
}
const curve = (a: Point, b: Point) => {
  const d = Math.max(48, Math.abs(b.x - a.x) * 0.48)
  return (
    'M' +
    a.x +
    ' ' +
    a.y +
    ' C' +
    (a.x + d) +
    ' ' +
    a.y +
    ' ' +
    (b.x - d) +
    ' ' +
    b.y +
    ' ' +
    b.x +
    ' ' +
    b.y
  )
}
function Canvas({
  source,
  feature,
  targets,
  edit,
  go,
}: {
  source: Source
  feature: Feature
  targets: Map<string, Target>
  edit: (index: number) => void
  go: any
}) {
  const ref = useRef(null),
    drag = useRef(null)
  const { routes } = feature
  const count = routes.length
  const [compact, narrow] = useState(false)
  const height = compact ? 175 + Math.max(1, count) * 158 + 64 : Math.max(1, count) * 172 + 98
  const [offset, move] = useState({ x: 0, y: 0, z: 1 })
  const layoutKey = 'aurabot:subscriptions:' + JSON.stringify([source.plugin, feature.id, compact])
  const [positions, place] = useState({})
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(layoutKey) || '{}')
      const points = Object.fromEntries(
        Object.entries(saved).filter(
          ([k, p]: [string, any]) =>
            (k === 'source' || Number(k) < count) && Number.isFinite(p?.x) && Number.isFinite(p?.y),
        ),
      )
      place(points)
    } catch {
      place({})
    }
  }, [layoutKey, count])
  const [wire, draw] = useState(null)
  const start = compact ? { x: 24, y: 16 } : { x: 24, y: height / 2 - 73 }
  const outputs = (i: number) =>
    compact ? { x: 72, y: 178 + 158 * i } : { x: 358, y: 30 + 172 * i }
  const fit = () => {
    const el = ref.current
    if (!el) return
    const small = el.clientWidth < 532
    if (small !== compact) {
      narrow(small)
      place({})
      return
    }
    const width = small ? 348 : 646
    const z = small
      ? Math.min(1.12, el.clientWidth / width)
      : Math.min(1.18, Math.max(0.7, Math.min(el.clientWidth / width, el.clientHeight / height)))
    move({
      x: (el.clientWidth - width * z) / 2,
      y: Math.max(0, (el.clientHeight - height * z) / 2),
      z,
    })
  }
  useEffect(() => {
    const observer = new ResizeObserver(fit)
    observer.observe(ref.current)
    fit()
    return () => observer.disconnect()
  }, [count, compact])
  const zoom = (n: number) => {
    const z = Math.max(0.32, Math.min(2, offset.z + n)),
      el = ref.current
    const scale = (a: number, v: number) => v - ((v - a) * z) / offset.z
    move({ z, x: scale(offset.x, el.clientWidth / 2), y: scale(offset.y, el.clientHeight / 2) })
  }
  const src = positions.source || start
  const port = compact ? { x: src.x + 16, y: src.y + 125 } : { x: src.x + 222, y: src.y + 56 }
  const link = (p: Point) =>
    compact && p.y > port.y + 24
      ? 'M' +
        port.x +
        ' ' +
        port.y +
        ' V' +
        (p.y - 20) +
        ' Q' +
        port.x +
        ' ' +
        p.y +
        ' ' +
        (port.x + 20) +
        ' ' +
        p.y +
        ' H' +
        p.x
      : curve(port, p)
  const add = compact
    ? { x: 72, y: outputs(count).y }
    : { x: 358, y: count ? outputs(count).y - 10 : start.y + 30 }
  function begin(e, id, point?) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, id, point, moved: false }
  }
  function motion(e) {
    const d = drag.current
    if (!d) return
    const x = e.clientX - d.x,
      y = e.clientY - d.y
    if (Math.abs(x) + Math.abs(y) < 4 && !d.moved) return
    d.moved = true
    if (d.id === 'pan') move({ ...offset, x: d.point.x + x, y: d.point.y + y })
    else if (d.id === 'wire') draw({ x: port.x + x / offset.z, y: port.y + y / offset.z })
    else
      place({ ...positions, [d.id]: { x: d.point.x + x / offset.z, y: d.point.y + y / offset.z } })
  }
  function end(e) {
    const d = drag.current
    drag.current = null
    draw(null)
    if (!d || e.type === 'pointercancel') return
    if (d.id === 'wire') {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sp-route]')
      edit(hit ? Number(hit.getAttribute('data-sp-route')) : count)
    } else if (!d.moved && typeof d.id === 'number') edit(d.id)
    else if (d.moved && d.id !== 'pan') {
      try {
        localStorage.setItem(layoutKey, JSON.stringify(positions))
      } catch {}
    }
  }
  return (
    <div
      className={'sp-stage' + (compact ? ' sp-vertical' : '')}
      ref={ref}
      onPointerDown={(e) => begin(e, 'pan', offset)}
      onPointerMove={motion}
      onPointerUp={end}
      onPointerCancel={end}
      style={{
        backgroundPosition: offset.x + 'px ' + offset.y + 'px',
        backgroundSize: 22 * offset.z + 'px ' + 22 * offset.z + 'px',
      }}
    >
      <div
        className="sp-world"
        style={{
          transform: 'translate(' + offset.x + 'px,' + offset.y + 'px) scale(' + offset.z + ')',
        }}
      >
        <svg width="1" height="1" style={{ overflow: 'visible', position: 'absolute' }}>
          {routes.map((r, i) => {
            const p = positions[i] || outputs(i)
            const d = link({ x: p.x, y: p.y + 71 })
            return (
              <g
                key={i}
                className={'sp-wire sp-' + r.mode}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => edit(i)}
              >
                <path d={d} fill="none" stroke="transparent" strokeWidth="16" />
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeDasharray={r.mode === 'one' ? '6 5' : undefined}
                />
              </g>
            )
          })}
          {!count && (
            <path
              d={link({ x: add.x, y: add.y + 26 })}
              fill="none"
              stroke="currentColor"
              opacity=".3"
              strokeDasharray="4 5"
              strokeWidth="2"
            />
          )}
          {wire && (
            <path
              d={curve(port, wire)}
              fill="none"
              stroke="var(--sp-accent)"
              strokeWidth="3"
              pointerEvents="none"
            />
          )}
        </svg>
        <div
          className="sp-node sp-input"
          style={{ left: src.x, top: src.y }}
          onPointerDown={(e) => begin(e, 'source', src)}
        >
          <div className="sp-caption">
            <Icon id="feed" />
            {source.name}
          </div>
          <strong>{feature.name}</strong>
          <button
            className="sp-port"
            aria-label="拖出新连线"
            onPointerDown={(e) => begin(e, 'wire')}
            onClick={(e) => {
              if (!e.detail) edit(count)
            }}
          >
            <Icon id="plus" />
          </button>
          <button
            className="sp-settings"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => go('ext:' + moduleId(source))}
          >
            <Icon id="settings" />
            来源设置
          </button>
        </div>
        {routes.map((r, i) => {
          const p = positions[i] || outputs(i)
          return (
            <button
              key={i}
              data-sp-route={i}
              className={'sp-node sp-output sp-' + r.mode}
              style={{ left: p.x, top: p.y }}
              onPointerDown={(e) => begin(e, i, p)}
              onClick={(e) => {
                if (!e.detail) edit(i)
              }}
            >
              <span className="sp-caption">
                <Icon id={r.mode} />
                {r.mode === 'one' ? '随机选一' : r.targets.length === 1 ? '单独发送' : '逐个发送'}
                <span>{r.chance === 100 ? '每次' : r.chance + '%'}</span>
                <Icon id="edit" />
              </span>
              {r.targets.slice(0, 2).map((k) => {
                const t = targets.get(k)
                return (
                  <span key={k} className="sp-target">
                    <Icon id={t?.type || 'group'} />
                    {t ? <TargetName target={t} /> : <b>已失效</b>}
                    <small>{t?.online ? t.platform : t ? '离线' : '请移除'}</small>
                  </span>
                )
              })}
              <small>
                {r.targets.length > 2 ? '另有 ' + (r.targets.length - 2) + ' 个目标 · ' : ''}共{' '}
                {r.targets.length} 个目标
                {r.targets.some((k) => !targets.has(k)) ? ' · 有失效目标' : ''}
              </small>
            </button>
          )
        })}
        <button
          className="sp-add"
          style={{ left: add.x, top: add.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => edit(count)}
        >
          <Icon id="plus" />
          {count ? '叠加投递策略' : '连接白名单目标'}
        </button>
      </div>
      <div className="sp-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label="缩小" onClick={() => zoom(-0.12)}>
          <Icon id="minus" />
        </button>
        <small>{Math.round(offset.z * 100)}%</small>
        <button aria-label="放大" onClick={() => zoom(0.12)}>
          <Icon id="plus" />
        </button>
        <button
          aria-label="整理画布"
          onClick={() => {
            try {
              localStorage.removeItem(layoutKey)
            } catch {}
            place({})
            fit()
          }}
        >
          <Icon id="fit" />
        </button>
      </div>
    </div>
  )
}
type ModuleStatus = {
  id: string
  name: string
  version?: string
  running?: string
  enabled?: boolean
  error?: string
  startedAt?: number
  usesSubscriptions?: boolean
}

export function SubscriptionBoard({
  go,
  toast,
  modules = [],
}: {
  go: (id: string) => unknown
  toast: (text: string, kind: string) => void
  modules?: ModuleStatus[]
}) {
  const providers = modules.filter((m) => m.usesSubscriptions)
  const generation = JSON.stringify(providers.map((m) => [m.id, m.version, m.running, m.startedAt]))
  const [data, update] = useState(null),
    [query, search] = useState(''),
    [destination, filter] = useState(''),
    [active, select] = useState(['', '']),
    [index, edit] = useState(null),
    [busy, lock] = useState(false),
    [error, report] = useState(''),
    [reset, confirm] = useState(false)
  const request = useRef(0)
  const board = useRef(null)
  const refreshNames = useRef(null)
  async function load(attempt = 0) {
    clearTimeout(refreshNames.current)
    const n = ++request.current
    const result = await get(attempt ? '/subscriptions/targets' : path)
    if (n !== request.current) return
    if (!result.ok) {
      if (!attempt) report(result.message || '读取来源失败')
      return
    }
    if (attempt) update((current) => ({ ...current, targets: result.targets }))
    else {
      report('')
      update(result)
    }
    if (result.namesPending && attempt < 6)
      refreshNames.current = setTimeout(() => load(attempt + 1), Math.min(4000, 800 * (attempt + 1)))
  }
  useEffect(() => {
    edit(null)
    confirm(false)
    load()
    return () => {
      clearTimeout(refreshNames.current)
      request.current++
    }
  }, [generation])
  const providerIds = new Set(providers.map((m) => m.id))
  const catalog: Source[] = (data?.sources || []).filter((s: Source) => providerIds.has(moduleId(s)))
  const targets: Target[] = data?.targets || []
  const map = new Map(targets.map((t) => [t.key, t]))
  const needle = query.trim().toLowerCase()
  const filtered = Boolean(needle || destination)
  const sources = !filtered
    ? catalog
    : catalog
        .map((s) => ({
          ...s,
          features: s.features.filter(
            (f) =>
              (!destination || f.routes.some((r) => r.targets.includes(destination))) &&
              [s.name, f.name, f.identity, f.description, f.id]
                .join(' ')
                .toLowerCase()
                .includes(needle),
          ),
        }))
        .filter((s) => s.features.length)
  function changeFilter(text: string, target: string) {
    confirm(false)
    search(text)
    filter(target)
  }
  const registered = new Set(catalog.map(moduleId))
  const pending = providers.filter((m) => !registered.has(m.id))
  const source = sources.find((s) => s.plugin === active[0]) || sources[0]
  const feature = source?.features.find((f) => f.id === active[1]) || source?.features[0]
  React.useLayoutEffect(() => {
    const el = board.current
    if (!el) return
    for (const list of el.querySelectorAll('.sp-layout aside, .sp-mobile')) {
      const selected = list.querySelector('button[aria-pressed="true"]')
      if (!selected || list.scrollWidth <= list.clientWidth) continue
      const left = selected.getBoundingClientRect().left - list.getBoundingClientRect().left
      list.scrollLeft += left + (selected.clientWidth - list.clientWidth) / 2
    }
  }, [source?.plugin, feature?.id, query, destination])
  const routes = feature?.routes || []
  const stale = routes.some((r) => r.targets.some((k) => !map.has(k)))
  async function save(routes: Route[], reset = false) {
    if (busy || !source || !feature) return
    lock(true)
    const result = await post(path, {
      plugin: source.plugin,
      feature: feature.id,
      revision: feature.revision,
      bindingRevision: feature.bindingRevision,
      routes,
      reset,
    })
    if (!result.ok) {
      report(result.message || '保存失败')
      lock(false)
      return
    }
    if (!reset) {
      const fresh = { ...feature, routes, custom: true, revision: result.revision }
      update({
        ...data,
        sources: catalog.map((s) =>
          s.plugin === source.plugin
            ? { ...s, features: s.features.map((f) => (f === feature ? fresh : f)) }
            : s,
        ),
      })
    }
    edit(null)
    confirm(false)
    toast('已保存推送范围', 'ok')
    await load()
    lock(false)
  }
  return (
    <section ref={board} className="sp-board">
      <style>{styles}</style>
      <div className="sp-line sp-top">
        <strong>推送画布</strong>
        <small>
          {sources.reduce((count, s) => count + s.features.length, 0)} 个来源 · {targets.length}{' '}
          个白名单目标
        </small>
        <button
          disabled={busy}
          onClick={() => {
            confirm(false)
            load()
          }}
          aria-label="刷新来源和白名单"
        >
          <Icon id="refresh" />
        </button>
      </div>
      {catalog.length > 0 && (
        <div className="sp-filters">
          <div className="sp-search">
            <Icon id="search" />
            <input
              type="search"
              placeholder="搜索 UP 主、玩家或 ID"
              aria-label="搜索订阅来源"
              value={query}
              onChange={(e) => changeFilter(e.target.value, destination)}
            />
          </div>
          <select
            aria-label="按接收目标筛选"
            value={destination}
            onChange={(e) => changeFilter(query, e.target.value)}
          >
            <option value="">全部接收目标</option>
            {destination && !map.has(destination) && (
              <option value={destination}>目标已失效</option>
            )}
            {targets.map((t) => (
              <option value={t.key} key={t.key}>
                {types[t.type]} · {targetLabel(t)} · {t.platform} / {t.botId}
              </option>
            ))}
          </select>
          {filtered && <button onClick={() => changeFilter('', '')}>清除筛选</button>}
        </div>
      )}
      {error && index === null && (
        <div className="sp-warn" role="alert">
          {error}
        </div>
      )}
      {data && pending.length > 0 && (
        <div className="sp-pending">
          {pending.map((m) => {
            const reason = m.error
              ? '启动失败，请检查配置和依赖'
              : m.running
                ? '尚未注册来源，请检查插件版本或重新加载'
                : m.enabled
                  ? '等待启动，请检查依赖'
                  : '已停用，启用后可配置推送'
            return (
              <div className="sp-line" key={m.id}>
                <div>
                  <b>{m.name}</b>
                  {m.version && <span> v{m.version}</span>}
                  <small>{reason}</small>
                </div>
                <button onClick={() => go('ext:' + m.id)}>去设置</button>
              </div>
            )
          })}
        </div>
      )}
      {!source ? (
        <div className="sp-empty">
          {filtered ? (
            <strong>没有符合筛选条件的订阅来源</strong>
          ) : data ? (
            <>
              <Icon id="feed" />
              <strong>还没有订阅来源</strong>
              <span>启用支持订阅的插件后，可以在这里选择推送来源。</span>
              <button className="sp-main" onClick={() => go('market')}>
                浏览插件市场
              </button>
            </>
          ) : error ? (
            '请刷新重试'
          ) : (
            '正在读取订阅来源…'
          )}
        </div>
      ) : (
        <div className="sp-layout">
          <aside>
            <div className="sp-muted">订阅来源</div>
            {sources.map((s) => (
              <div key={s.plugin}>
                <button
                  className="sp-source"
                  title={s.plugin}
                  aria-pressed={s === source}
                  onClick={() => {
                    select([s.plugin, s.features[0]?.id || ''])
                    confirm(false)
                  }}
                >
                  <Icon id="feed" />
                  <b>{s.name}</b>
                  <small>{s.features.length}</small>
                </button>
                {s === source && (
                  <div className="sp-functions">
                    {s.features.map((f) => (
                      <button
                        key={f.id}
                        aria-pressed={feature === f}
                        onClick={() => {
                          select([s.plugin, f.id])
                          confirm(false)
                        }}
                      >
                        <span
                          title={[f.name, f.identity, f.description].filter(Boolean).join(' · ')}
                        >
                          <b>{f.name}</b>
                          {f.identity && <small>{f.identity}</small>}
                        </span>
                        <small title="接收目标数">
                          {new Set(f.routes.flatMap((r) => r.targets)).size}
                        </small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </aside>
          <main>
            {!feature ? (
              <div className="sp-empty">
                <Icon id="feed" />
                <strong>{source.name} · 暂无订阅</strong>
                <span>{source.emptyHint || '订阅后刷新即可查看推送来源。'}</span>
                <button
                  className="sp-main"
                  onClick={() => go('ext:' + moduleId(source))}
                >
                  来源设置
                </button>
              </div>
            ) : (
              <>
                <div className="sp-mobile">
                  {source.features.map((f) => (
                    <button
                      key={f.id}
                      aria-pressed={feature === f}
                      onClick={() => {
                        select([source.plugin, f.id])
                        confirm(false)
                      }}
                    >
                      <span>
                        {f.name}
                        {f.identity && <small>{f.identity}</small>}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="sp-line sp-bar">
                  <div>
                    <strong>{feature.name}</strong>
                    <small>
                      {feature.identity && feature.identity + ' · '}
                      {feature.description ||
                        (feature.custom
                          ? '自定义范围 · 同一目标只发送一次'
                          : '跟随会话订阅 · 添加连线后独立管理')}
                    </small>
                  </div>
                  <button className="sp-main" disabled={busy} onClick={() => edit(routes.length)}>
                    <Icon id="plus" />
                    新增投递
                  </button>
                </div>
                {stale && (
                  <div className="sp-line sp-warn">
                    部分接收账号或白名单已发生变化。
                    <button
                      disabled={busy}
                      onClick={() =>
                        save(
                          routes
                            .map((r) => ({ ...r, targets: r.targets.filter((k) => map.has(k)) }))
                            .filter((r) => r.targets.length),
                        )
                      }
                    >
                      移除全部失效目标
                    </button>
                  </div>
                )}
                {!targets.length && (
                  <div className="sp-line sp-warn">
                    暂无可选目标，请先连接账号并设置白名单。
                    <button onClick={() => go('access')}>访问控制</button>
                  </div>
                )}
                <Canvas
                  key={JSON.stringify([source.plugin, feature.id, feature.revision])}
                  source={source}
                  feature={feature}
                  targets={map}
                  edit={(i) => {
                    if (!busy) {
                      report('')
                      edit(i)
                    }
                  }}
                  go={go}
                />
                <div className="sp-line sp-bottom">
                  <small>
                    {feature.custom && !routes.length
                      ? '已暂停推送'
                      : routes.length +
                        ' 条连线 · ' +
                        new Set(routes.flatMap((r) => r.targets)).size +
                        ' 个目标'}{' '}
                    · 拖动画布，点击连线编辑
                  </small>
                  {feature.custom && (
                    <button
                      disabled={busy}
                      onClick={() => (reset ? save([], true) : confirm(true))}
                    >
                      {reset ? '确认恢复原订阅' : '恢复默认'}
                    </button>
                  )}
                </div>
              </>
            )}
          </main>
          {feature && index !== null && (
            <Editor
              initial={routes[index] || empty()}
              targets={targets}
              busy={busy}
              error={error}
              feature={[feature.name, feature.identity].filter(Boolean).join(' · ')}
              onClose={() => {
                edit(null)
                report('')
              }}
              onDelete={
                routes[index] ? () => save(routes.filter((_, i) => i !== index)) : undefined
              }
              onSave={(r) => save([...routes.slice(0, index), r, ...routes.slice(index + 1)])}
            />
          )}
        </div>
      )}
    </section>
  )
}
