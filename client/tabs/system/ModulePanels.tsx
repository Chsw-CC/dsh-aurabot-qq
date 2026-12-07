import { SchemaRows } from './SchemaRows.tsx'
import type { BotScopeOption } from './BotScopeBar.tsx'
import { PersonaMarket } from './PersonaMarket.tsx'
import { MarketUpdates } from './MarketUpdates.tsx'
import { createFfmpegView } from '../../../packages/modules/ffmpeg/web/client.ts'
import { HttpRulesPanel } from '../../../packages/modules/http/web/client.ts'
import { ConflictNotice } from '../../core/ui/reset-settings.ts'
import { PluginUsage } from './plugin-usage.ts'
import { internalFeatures } from '../../core/nav.ts'
import { confirmAction, confirmRemoval } from '../../core/ui/dialog.ts'
import { Schema, schemaDefaults, schemaToField, schemaToSettings } from '../../../src/core/config/shape/schema.ts'
import { SatoriAccount } from '../overview/satori-account.ts'
import { SchemaField, fieldVisible } from './schema-field.ts'
import React, { useState, useEffect, useRef } from '../../core/ui/react.ts'
import { API, get, panelGet, post } from '../../core/api/api.ts'
import { copy } from '../../core/ui/format.ts'
import { pluginSettingsTab, PanelBoundary } from '../../core/nav.ts'
import { Btn, Card, Empty, Range, Row, Seg, Select, Switch, cx, h } from '../../core/ui/ui.ts'

// ---------------- 扩展：模块 ----------------
const MOD_STATE = (m) => {
  if (m.safeSkipped) return { cls: 'dim', text: '安全模式，没加载' }
  if (!m.enabled) return { cls: 'dim', text: '关着' }
  if (m.running && m.serviceState)
    return m.serviceState === 'ready'
      ? { cls: 'ok', text: '最近一次调用成功' }
      : {
          cls: m.serviceState === 'failed' ? 'err' : 'warn',
          text:
            m.serviceState === 'testing'
              ? '正在检测服务'
              : m.serviceState === 'failed'
                ? '服务测试失败'
                : '服务待验证',
        }
  if (m.running === 'user' && m.builtin) return { cls: 'mine', text: '用的是你的版本' }
  if (m.running === 'user') return { cls: 'mine', text: '在跑' }
  if (m.running === 'builtin' && m.fallback) return { cls: 'warn', text: '你的版本没加载成功，先用内置的' }
  if (m.running === 'builtin') return { cls: '', text: '在跑' }
  return { cls: 'err', text: m.error ? '没加载成功' : '没在跑' }
}

/** 一个模块一行：开关、状态、报错，能复制来改 / 用回内置的 / 重新加载。 */

function ModuleRow({ m, st, draft, setModules, toast, reload, changePlugin, go }) {
  const s = MOD_STATE(m)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(null)
  const setMod = async (patch) => {
    setSaving(patch.enabled === false ? '停用中…' : patch.enabled ? '启用中…' : '切换中…')
    try {
      const r = Object.hasOwn(patch, 'enabled')
        ? await changePlugin(m, patch.enabled)
        : await post('/save', { modules: { [m.id]: patch } })
      if (!r) return
      if (r.ok === false) throw new Error(r.message || '保存失败')
      if (r.modules) setModules(r.modules)
      await reload()
    } catch (error) {
      toast(error.message, 'err')
    } finally {
      setSaving(null)
    }
  }
  const act = async (path, body, okMsg) => {
    const r = await post(path, body)
    toast(r.message || okMsg, r.ok === false ? 'err' : 'ok')
    if (r.list) setModules(r.list)
    if (r.modules) setModules(r.modules)
    if (r.prompt && r.ok) copy(r.prompt, toast)
    reload()
    return r
  }
  const remove = async (path, action) => {
    const purge = await confirmRemoval(
      m.name,
      m.builtin ? '移除本地副本后会使用内置版本。' : '模块目录和本地改动将移到回收目录。',
    )
    if (purge === null) return
    await act(
      path,
      { id: m.id, purge },
      action === '卸载' ? '卸载好了' : m.builtin ? '副本删掉了，现在用内置的' : '删掉了',
    )
  }
  const what = [
    m.tools.length ? '工具：' + m.tools.join('、') : '',
    m.commands.length ? '命令：' + m.commands.map((c) => '/' + c).join(' ') : '',
  ]
    .filter(Boolean)
    .join('　')
  const errs = (m.error ? [{ label: '加载', message: m.error }] : []).concat(m.errors || [])
  return (
    <div className="ab-mod">
      <div className="main">
        <div className="nm">
          {m.name}
          <code>{m.id}</code>
          <span className={cx('ab-badge', s.cls)}>{s.text}</span>
          {m.kind === 'adapter' ? (
            <span className="ab-badge" title="适配器插件：把某个平台接进框架">
              适配器
            </span>
          ) : null}
          {m.outdated ? (
            <span
              className="ab-badge warn"
              title={'你复制 / 替换时内置的是 ' + m.forkedFrom + '，现在是 ' + m.builtinVersion}
            >
              内置版本更新了
            </span>
          ) : null}
        </div>
        {m.description ? <div className="ds">{m.description}</div> : null}
        {what ? <div className="what">{what}</div> : null}
        {errs.length ? (
          <div className="ab-note err" style={{ marginTop: 6 }}>
            <div style={{ cursor: 'pointer' }} onClick={() => setOpen(!open)}>
              {(open ? '▾ ' : '▸ ') +
                errs.length +
                ' 条报错：' +
                String(errs[0].message).split('\n')[0].slice(0, 120)}
            </div>
            {open ? (
              <div className="ab-code">
                {errs
                  .map(
                    (e: any) =>
                      (e.at ? new Date(e.at).toLocaleTimeString() + ' ' : '') +
                      (e.label || '') +
                      '：' +
                      e.message,
                  )
                  .join('\n\n')}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="acts">
          <Btn small onClick={() => go(pluginSettingsTab(m.id, m.kind, st))}>
            去设置
          </Btn>
          {m.hasUser && (
            <details className="ab-module-actions">
              <summary>更多操作</summary>
              <div className="ab-flex">
                <Btn
                  small
                  onClick={() =>
                    post('/modules/open?id=' + encodeURIComponent(m.id)).then((r) => toast(r.message))
                  }
                >
                  打开文件夹
                </Btn>
                <Btn
                  small
                  onClick={() =>
                    get('/modules/prompt?id=' + encodeURIComponent(m.id)).then((r) =>
                      copy(r.prompt, toast, '复制好了，粘给 DSH，把【】里那句换成你想要的'),
                    )
                  }
                >
                  复制给 DSH 的话
                </Btn>
                {!m.safeSkipped ? (
                  <Btn small onClick={() => act('/modules/reload', { id: m.id }, '重新加载好了')}>
                    重新加载
                  </Btn>
                ) : null}
                {!(m.builtin && m.kind === 'adapter') && m.community ? (
                  <Btn
                    small
                    kind="danger"
                    onClick={() => remove('/modules/community/remove', '卸载')}
                    title="从市场卸载，源码和本地改动会归档到 modules/.trash"
                  >
                    卸载
                  </Btn>
                ) : null}
                {!(m.builtin && m.kind === 'adapter') && !m.community ? (
                  <Btn
                    small
                    kind="danger"
                    onClick={() => remove('/modules/remove', m.builtin ? '删除副本' : '删除')}
                    title={
                      m.builtin
                        ? '删掉你复制 / 改的版本，之后用回内置模块'
                        : '删掉 modules/' + m.id + ' 和它的缓存'
                    }
                  >
                    {m.builtin ? '删除副本' : '删除'}
                  </Btn>
                ) : null}
              </div>
            </details>
          )}
        </div>
      </div>
      <div className="side">
        {saving && (
          <span role="status" className="ab-muted ab-small">
            {saving}
          </span>
        )}
        {m.locked ? null : (
          <Switch
            disabled={Boolean(saving)}
            on={m.enabled}
            onChange={(v) => setMod({ enabled: v })}
            title={m.enabled ? '关掉这个模块' : '打开这个模块'}
          />
        )}
        {m.builtin && m.hasUser ? (
          <label className="ab-small ab-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            用内置的
            <Switch
              disabled={Boolean(saving)}
              on={m.useBuiltin}
              onChange={(v) => setMod({ useBuiltin: v })}
            />
          </label>
        ) : null}
      </div>
    </div>
  )
}

const DEVELOPMENT_GUIDE = 'https://aureth-labs.github.io/dsh-aurabot-qq-docs/llms.txt'

const CAP_LABEL = {
  network: '联网',
  filesystem: '读写本机文件',
  process: '启动其他程序',
  'dynamic-code': '动态执行代码',
  'plugin-config': '读写插件配置（含账号 Cookie）',
  'plugin-internals': '使用插件内部接口',
}

const CATEGORY_LABEL = {
  builtin: '内置插件',
  adapter: '适配器',
  platform: '逛平台',
  social: '聊天互动',
  creative: '创作',
  desktop: '桌面',
  manage: '管理',
  tool: '工具',
}

const capText = (m) => (m.capabilities || []).map((c) => CAP_LABEL[c] || c)
/**
 * 模块排序（纯函数，测试可直接调用）：
 * - default：保持索引里的原顺序
 * - hot：按 GitHub 下载次数，同分按名字
 * - latest：按发布时间（索引 publishedAt → GitHub Release 时间），没时间的保持原顺序排最后
 * - updated：按最近更新时间（索引 updatedAt → publishedAt → Release 时间），同上
 */

const marketTimeOf = (m, mode) => {
  const fields =
    mode === 'latest'
      ? [m.publishedAt, m.releasedAt, m.updatedAt]
      : [m.updatedAt, m.publishedAt, m.releasedAt]
  for (const value of fields) {
    const t = Date.parse(String(value || ''))
    if (Number.isFinite(t)) return t
  }
  return 0
}

const sortMarketModules = (list, mode) => {
  const arr = Array.isArray(list) ? list.slice() : []
  if (mode === 'hot') {
    return arr.sort(
      (a, b) =>
        (Number(b.downloads) || 0) - (Number(a.downloads) || 0) ||
        String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh'),
    )
  }
  if (mode === 'latest' || mode === 'updated') {
    return arr
      .map((m, i) => ({ m, i, t: marketTimeOf(m, mode) }))
      .sort((a, b) => b.t - a.t || a.i - b.i)
      .map((x) => x.m)
  }
  return arr
}

const marketCategory = (m) => (m.kind === 'adapter' ? 'adapter' : m.builtin ? 'builtin' : m.category)
const marketName = (m) =>
  m.kind === 'adapter' || m.category === 'adapter'
    ? 'adapter-' + String(m.id.split('/').pop()).replace(/^adapter[-\s·]*/i, '')
    : m.name

function Market(props) {
  const [section, setSection] = useState('modules')
  const tabs = [
    { value: 'modules', label: '插件市场' },
    { value: 'personas', label: '人格市场' },
  ]
  return (
    <div className="ab-grid">
      <div className="ab-market-tabs" role="tablist" aria-label="市场切换">
        {tabs.map((tab) => {
          const active = section === tab.value
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              id={'market-tab-' + tab.value}
              aria-selected={active}
              aria-controls={'market-panel-' + tab.value}
              className={cx('ab-market-tab', active && 'on')}
              onClick={() => setSection(tab.value)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div
        role="tabpanel"
        id={'market-panel-' + section}
        aria-labelledby={'market-tab-' + section}
      >
        {section === 'personas' ? (
          <PersonaMarket toast={props.toast} reload={props.reload} />
        ) : (
          <PluginMarket {...props} />
        )}
      </div>
    </div>
  )
}

function PluginMarket({ st, toast, reload, go }) {
  const [data, setData] = useState(null)
  const [updateList, setUpdateList] = useState(null)
  const [busy, setBusy] = useState('')
  const [prog, setProg] = useState(null)
  const [q, setQ] = useState('')
  const [show, setShow] = useState('all')
  const [cat, setCat] = useState('')
  const [sort, setSort] = useState('hot') // hot | latest | updated | default
  const [loading, setLoading] = useState(false)
  const requestId = useRef(0)
  const load = async (force?) => {
    const id = ++requestId.current
    setLoading(true)
    try {
      const result = await panelGet('/modules/community' + (force ? '?force=1' : ''), { timeout: 25000 })
      if (id === requestId.current) setData(result)
    } catch (error) {
      if (id === requestId.current)
        setData({ ok: false, message: error instanceof Error ? error.message : '请检查网络连接' })
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [])
  // 模块市场地址：下拉选官方源（GitHub / Gitee 镜像）或自定义。拉当前值与可选源，改完可保存或恢复默认。
  const [builtins, setBuiltins] = useState([])
  const loadBuiltins = () => get('/modules/builtins').then((r) => setBuiltins((r.list || []).filter((m) => !internalFeatures.has(m.id))))
  useEffect(() => {
    loadBuiltins()
  }, [])
  const [regUrl, setRegUrl] = useState('')
  const [regDef, setRegDef] = useState('')
  const [regSources, setRegSources] = useState([])
  const [regMode, setRegMode] = useState('')
  const loadReg = () =>
    get('/panel/market/registry').then((r) => {
      if (!r.ok) return
      setRegUrl(r.registryUrl || '')
      setRegDef(r.default || '')
      setRegMode('')
      if (Array.isArray(r.sources) && r.sources.length) setRegSources(r.sources)
    })
  useEffect(() => {
    loadReg()
  }, [])
  const REG_SOURCE_FALLBACK = [
    {
      id: 'github',
      label: 'GitHub 官方源',
      url: 'https://raw.githubusercontent.com/aureth-labs/dsh-aurabot-qq-market-dev/market/market.json',
    },
    {
      id: 'pages',
      label: 'GitHub Pages',
      url: 'https://aureth-labs.github.io/dsh-aurabot-qq-market-dev/market.json',
    },
    { id: 'custom', label: '自定义', url: '' },
  ]
  const regList = regSources.length ? regSources : REG_SOURCE_FALLBACK
  const regClean = String(regUrl || '')
    .trim()
    .replace(/\/+$/, '')
  const regMatched = (
    regList.find((s) => s.id !== 'custom' && s.url && s.url.replace(/\/+$/, '') === regClean) || {}
  ).id
  const regPreset = regMode || regMatched || (regClean ? 'custom' : 'github')
  const pickSource = (id) => {
    const s = regList.find((x) => x.id === id)
    setRegMode(id)
    setRegUrl(s && s.url ? s.url : '')
  }
  const regHint =
    regPreset === 'local'
      ? '从本机经校验的发行包安装，支持离线开发测试。'
      : regPreset === 'pages'
        ? '使用 GitHub Pages 的 V2 市场索引。'
        : regPreset === 'custom'
          ? '自定义地址：填指向 index.json 的完整 http(s) 链接；留空等于用 GitHub 官方源。'
          : 'GitHub 官方源：默认地址，国内访问 raw.githubusercontent.com 可能不稳。'
  const saveReg = async (override?) => {
    setBusy('reg')
    try {
      const value = typeof override === 'string' ? override : String(regUrl).trim()
      const r = await post('/panel/market/registry', { registryUrl: value })
      if (!r.ok) toast(r.message || '没成功', 'err')
      else {
        toast(r.message || '保存好了', 'ok')
        loadReg()
        load(true)
      }
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy('')
    }
  }
  // 一直查进度：恢复备份、老用户迁移时模块在后台装，不是从这个页面点的
  useEffect(() => {
    let was = false
    const tick = () =>
      get('/modules/community/progress').then((r) => {
        const now = r.progress || null
        setProg(now)
        if (was && !now) load()
        was = Boolean(now)
      })
    const t = setInterval(tick, busy ? 300 : 1000)
    tick()
    return () => clearInterval(t)
  }, [busy])
  const percent = prog && prog.total ? Math.min(100, Math.round((prog.received / prog.total) * 100)) : 0
  const stageText = () => {
    if (prog.stage === 'index') return '读取模块列表…'
    if (prog.stage === 'install') return '解压安装…'
    if (prog.stage === 'start') return '启动模块…'
    return '下载中 ' + (prog.total ? percent + '%' : Math.round(prog.received / 1024) + ' KB')
  }
  const progText = (word) => (prog ? stageText() : word + '中…')
  const STAGE_BAR = { index: 10, install: 90, start: 95 }
  const progBar = prog ? (
    <div className="ab-card" style={{ marginBottom: 12 }}>
      <div className="ab-flex" style={{ justifyContent: 'space-between' }}>
        <b>{'正在安装「' + (prog.name || prog.id) + '」'}</b>
        <span className="ab-muted ab-small">{stageText()}</span>
      </div>
      <div
        style={{
          height: 6,
          borderRadius: 3,
          background: 'var(--ab-foam-2)',
          marginTop: 8,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: (STAGE_BAR[prog.stage] || Math.max(12, 10 + percent * 0.8)) + '%',
            background: 'var(--ab-sea)',
            transition: 'width 150ms',
          }}
        />
      </div>
    </div>
  ) : null
  const done = async (r) => {
    toast(r.message, r.ok ? 'ok' : 'err')
    await load()
    reload()
  }
  const install = async (m) => {
    const caps = capText(m).join('、') || '无'
    const why =
      '模块：' +
      m.id +
      '\n版本：' +
      m.version +
      '\n作者：' +
      m.author +
      '\n能力：' +
      caps +
      '\n\n此插件未经人为审核，未经实践审核，确认安装吗？'
    if (!(await confirmAction((m.installed ? '更新' : '安装') + '「' + m.name + '」？\n\n' + why))) return
    if (m.replacesBuiltin && !(await confirmAction('「' + m.name + '」会替换同名内置模块，确定吗？'))) return
    setBusy(m.id)
    try {
      await done(
        await post('/modules/community/install', { id: m.id, confirmReplace: Boolean(m.replacesBuiltin) }),
      )
    } finally {
      setBusy('')
    }
  }
  const remove = async (m) => {
    const purge = await confirmRemoval(m.name, '模块目录和本地改动将移到回收目录。')
    if (purge === null) return
    setBusy(m.id)
    try {
      await done(await post('/modules/community/remove', { id: m.id, purge }))
    } finally {
      setBusy('')
    }
  }
  const changeBuiltin = async (m) => {
    const purge = m.installed
      ? await confirmRemoval(m.name, '可从模块市场重新安装。清理仅作用于插件专属数据目录与配置。')
      : false
    if (purge === null) return
    setBusy(m.id)
    try {
      const result = await post('/modules/builtins/install-state', {
        id: m.id,
        installed: !m.installed,
        purge,
      })
      toast(result.message, result.ok ? 'ok' : 'err')
      await loadBuiltins()
      await reload()
    } catch (error) {
      toast(error.message, 'err')
    } finally {
      setBusy('')
    }
  }
  const community = data?.list || []
  const updates = community.filter(m => m.installed && m.update && !m.blocked && !m.foreign)
  const list =
    cat === 'builtin'
      ? builtins
      : cat === 'adapter'
        ? [
            ...builtins.filter((m) => m.kind === 'adapter'),
            ...community.filter((m) => m.kind === 'adapter' && !builtins.some((b) => b.id === m.id)),
          ]
        : community
  const stats = (data && data.downloads) || {}
  const counts = {
    all: list.length,
    installed: list.filter((m) => m.installed).length,
    update: list.filter((m) => m.update).length,
  }
  const word = q.trim().toLowerCase()
  const cats = [
    ...new Set(['adapter', ...((data && data.list) || []).map(marketCategory).filter(Boolean), 'builtin']),
  ]
  // 安装量只能从 GitHub 读，读不到时热度排序不可用；最新发布/最近更新不受影响
  const canHot = !stats.failed && list.some((m) => Number(m.downloads) > 0)
  const effectiveSort = sort === 'hot' && !canHot ? 'default' : sort
  const timeMode = effectiveSort === 'latest' || effectiveSort === 'updated' ? effectiveSort : ''
  const filtered = list.filter(
    (m) =>
      (!cat || (cat === 'builtin' ? m.builtin : marketCategory(m) === cat)) &&
      (show === 'all' || (show === 'installed' && m.installed) || (show === 'update' && m.update)) &&
      (!word ||
        (marketName(m) + ' ' + m.id + ' ' + (m.description || '') + ' ' + (m.tags || []).join(' '))
          .toLowerCase()
          .includes(word)),
  )
  const shown = sortMarketModules(filtered, effectiveSort)
  const missingTimes = timeMode ? shown.filter((m) => !marketTimeOf(m, timeMode)).length : 0
  const dateTextOf = (m) => {
    const t = marketTimeOf(m, timeMode || 'latest')
    return t ? new Date(t).toISOString().slice(0, 10) : ''
  }
  const repoUrl = (m) => (/^https?:\/\//i.test(String(m.source || '')) ? m.source : '')
  const num = (n) =>
    Number(n) >= 10000 ? (Number(n) / 10000).toFixed(1).replace(/\.0$/, '') + ' 万' : String(Number(n) || 0)
  const chip = (id, label) => (
    <button key={id} type="button" className={cx('ab-chip', show === id && 'on')} onClick={() => setShow(id)}>
      <span>{label}</span>
      <span className="n">{counts[id]}</span>
    </button>
  )
  const card = (m) => {
    const settings = m.installed ? () => go(pluginSettingsTab(m.id, m.kind, st)) : null
    const note = [m.foreign ? '有同名的自己写的文件夹，不会覆盖' : '', m.blocked].filter(Boolean).join(' · ')
    const url = repoUrl(m)
    const displayName = marketName(m)
    const protectedAdapter = builtins.some((item) => item.id === m.id && item.kind === 'adapter')
    const title = url ? (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title="查看插件的 package.json"
        style={{ color: 'inherit', textDecoration: 'none' }}
      >
        {displayName}
      </a>
    ) : (
      displayName
    )
    return (
      <div key={m.id} className="ab-card" style={{ display: 'flex', flexDirection: 'column' }}>
        <h3>
          {title}
          {m.update ? <span className="ab-badge">可更新</span> : null}
        </h3>
        <div className="ab-small ab-muted">
          {'v' +
            (m.builtin ? m.version : m.installed || m.version) +
            (m.update ? ' → v' + m.version : '') +
            (Number(m.api) >= 2 ? ' · 接口 v2' : '') +
            (CATEGORY_LABEL[marketCategory(m)] ? ' · ' + CATEGORY_LABEL[marketCategory(m)] : '') +
            (m.author ? ' · ' + m.author : '') +
            (m.license ? ' · ' + m.license : '')}
        </div>
        {canHot ? (
          <div className="ab-small ab-muted" style={{ marginTop: 2 }}>
            {'下载 ' + num(m.downloads) + ' 次' + ' · 含更新'}
          </div>
        ) : null}
        {timeMode && dateTextOf(m) ? (
          <div className="ab-small ab-muted" style={{ marginTop: 2 }}>
            {(timeMode === 'updated' ? '最近更新 ' : '发布于 ') + dateTextOf(m)}
          </div>
        ) : null}
        {m.description ? (
          <p className="ab-desc" style={{ margin: '8px 0' }}>
            {m.description}
          </p>
        ) : null}
        {capText(m).length ? (
          <div className="ab-small ab-muted" style={{ marginBottom: 10 }}>
            {'会用到：' + capText(m).join('、')}
          </div>
        ) : null}
        {note ? (
          <div className="ab-note warn" style={{ marginBottom: 10 }}>
            {note}
          </div>
        ) : null}
        <div className="ab-flex" style={{ marginTop: 'auto' }}>
          {!m.installed && !m.foreign ? (
            <Btn
              small
              kind="primary"
              disabled={Boolean(busy || m.blocked)}
              onClick={() => (m.builtin ? changeBuiltin(m) : install(m))}
            >
              {busy === m.id ? progText('安装') : '安装'}
            </Btn>
          ) : null}
          {m.update ? (
            <Btn
              small
              kind="primary"
              disabled={Boolean(busy || m.blocked)}
              onClick={() => (m.builtin ? changeBuiltin(m) : install(m))}
            >
              {busy === m.id ? progText('更新') : '更新'}
            </Btn>
          ) : null}
          {m.installed && !protectedAdapter ? (
            <Btn
              small
              kind="ghost"
              disabled={Boolean(busy)}
              onClick={() => (m.builtin ? changeBuiltin(m) : remove(m))}
            >
              卸载
            </Btn>
          ) : null}
          {settings ? (
            <span style={{ marginInlineStart: 'auto' }}>
              <Btn small onClick={settings}>
                配置
              </Btn>
            </span>
          ) : null}
        </div>
      </div>
    )
  }
  return (
    <div className="ab-grid">
      {progBar}
      {updateList && <MarketUpdates items={updateList} progress={prog} onClose={() => setUpdateList(null)}
        onUpdated={() => Promise.all([load(), reload()])} />}
      <Card
        title="模块市场地址"
        collapsible
        defaultOpen={false}
        desc="选官方源，或填自己的索引——自建索引、ghproxy 中转、内网部署都行。换好后市场会立即按新地址刷新。"
      >
        <Row label="索引源" hint={regHint}>
          <div className="ab-registry-source">
            <select
              className="ab-select"
              aria-label="模块市场索引源"
              value={regPreset}
              onChange={(e) => pickSource(e.target.value)}
              data-empty={(regPreset ?? '') === '' || undefined}
            >
              {regList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {regPreset === 'custom' && (
              <input
                className="ab-input"
                aria-label="自定义市场地址"
                value={regUrl}
                placeholder={regDef || 'https://…/registry/index.json'}
                onChange={(e) => {
                  setRegMode('custom')
                  setRegUrl(e.target.value)
                }}
                data-empty={(regUrl ?? '') === '' || undefined}
              />
            )}
          </div>
        </Row>
        <div className="ab-flex" style={{ marginTop: 8 }}>
          <Btn small disabled={busy === 'reg'} onClick={() => saveReg()}>
            {busy === 'reg' ? '保存中…' : '保存市场设置'}
          </Btn>
          <Btn
            small
            disabled={busy === 'reg' || regPreset === 'github'}
            onClick={() => {
              setRegMode('github')
              setRegUrl(regDef || '')
              saveReg(regDef || '')
            }}
          >
            恢复默认 GitHub 源
          </Btn>
        </div>
      </Card>
      <Card
        title="搜索与筛选"
        right={
          <div className="ab-flex">
          <Btn small kind="ghost" disabled={loading} onClick={() => load(true)}>
            {loading ? '刷新中…' : '刷新'}
          </Btn>
          <Btn small kind="primary" disabled={Boolean(loading || busy || prog || !updates.length)}
            onClick={() => setUpdateList(updates)}>
            {updates.length ? '一键更新（' + updates.length + '）' : '一键更新'}
          </Btn>
          </div>
        }
      >
        <div className="ab-flex">
          <input
            className="ab-input"
            placeholder="搜模块"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-empty={(q ?? '') === '' || undefined}
          />
          {chip('all', '全部')}
          {chip('installed', '已安装')}
          {chip('update', '可更新')}
          {canHot ? (
            <button
              type="button"
              className={cx('ab-chip', effectiveSort === 'hot' && 'on')}
              onClick={() => setSort((v) => (v === 'hot' ? 'default' : 'hot'))}
              title="按模块安装包在 GitHub 上的下载次数排序"
            >
              按热度
            </button>
          ) : null}
          <button
            type="button"
            className={cx('ab-chip', effectiveSort === 'latest' && 'on')}
            onClick={() => setSort((v) => (v === 'latest' ? 'default' : 'latest'))}
            title="按模块当前版本的发布时间排序（索引 publishedAt，缺失时用 GitHub Release 时间）"
          >
            最新发布
          </button>
          <button
            type="button"
            className={cx('ab-chip', effectiveSort === 'updated' && 'on')}
            onClick={() => setSort((v) => (v === 'updated' ? 'default' : 'updated'))}
            title="按模块最近更新时间排序（索引 updatedAt，缺失时用发布时间）"
          >
            最近更新
          </button>
        </div>
        {cats.length ? (
          <div className="ab-flex" style={{ marginTop: 10 }}>
            {([''] as any[]).concat(cats as any[]).map((c) => (
              <button
                key={c || 'any'}
                type="button"
                className={cx('ab-chip', cat === c && 'on')}
                onClick={() => setCat(c)}
              >
                {c ? CATEGORY_LABEL[c] || c : '全部分类'}
              </button>
            ))}
          </div>
        ) : null}
        {stats.failed && list.length ? (
          <div className="ab-small ab-muted" style={{ marginTop: 8 }}>
            这次没读到下载次数（GitHub 接口连不上或额度用完了），按热度排不了，可以改用「最新发布 /
            最近更新」。
          </div>
        ) : null}
        {missingTimes ? (
          <div className="ab-small ab-muted" style={{ marginTop: 8 }}>
            {'有 ' + missingTimes + ' 个模块没有发布时间/更新时间，按原顺序排在最后。'}
          </div>
        ) : null}
        {((data && data.revoked) || []).map((r) => (
          <div key={r.id} className="ab-note err" style={{ marginTop: 10 }}>
            {'「' + r.id + '」' + r.version + ' 已撤回：' + r.reason + '。建议关闭或卸载。'}
          </div>
        ))}
      </Card>
      {!data && cat !== 'builtin' ? <Empty icon="⏳" text="加载中…" /> : null}
      {cat !== 'builtin' && data && data.ok === false ? (
        <div className="ab-note warn">
          {'市场打不开：' + data.message}{' '}
          <Btn small disabled={loading} onClick={() => load(true)}>
            重试
          </Btn>
        </div>
      ) : null}
      {data && data.ok !== false && !shown.length ? (
        <Empty icon="🐟" text={list.length ? '没有符合条件的模块' : '市场里还没有模块'} />
      ) : null}
      {shown.length ? <div className="ab-grid ab-market-grid">{shown.map(card)}</div> : null}
      <a href={DEVELOPMENT_GUIDE} target="_blank" rel="noreferrer">
        插件开发指南（llms.txt）
      </a>
    </div>
  )
}

/** 扩展页：所有模块（内置的 + 市场装的 + 自己写的）、安全模式。 */

function Modules({ st, draft, toast, reload, go, changePlugin }) {
  const [data, setData] = useState(null)
  const load = () => get('/modules').then(setData)
  useEffect(() => {
    load()
  }, [])
  useEffect(() => {
    if (data && st.modules) setData((d) => ({ ...d, list: st.modules }))
  }, [JSON.stringify(st.modules)])
  const setModules = (list) => list && setData((d) => ({ ...d, list }))
  if (!data) return <Empty icon="⏳" text="加载中…" />
  const list = (data.list || []).filter((m) => !internalFeatures.has(m.id))
  const builtin = list.filter((m) => m.builtin)
  const mine = list.filter((m) => !m.builtin && !m.community)
  const fromCommunity = list.filter((m) => m.community)
  const props = {
    st,
    go,
    draft,
    setModules,
    toast,
    changePlugin,
    reload: () => {
      reload()
      load()
    },
  }
  const copyGuide = async () => {
    let guide = ''
    try {
      const response = await fetch(DEVELOPMENT_GUIDE, {
        cache: 'no-cache',
        signal: AbortSignal.timeout(5000),
      })
      if (response.ok) {
        const text = (await response.text()).trim()
        if (text.startsWith('# AuraBot V2 ')) guide = text
      }
    } catch {
      /* 离线时提示词仍包含本地 API 文档路径。 */
    }
    const message = guide ? '已复制插件目录和完整开发指南' : '文档站暂不可用，已复制插件目录和指南链接'
    await copy(guide ? data.prompt + '\n\n' + guide : data.prompt, toast, message)
  }
  return (
    <div className="ab-grid">
      <Card
        className="ab-wide-options"
        title="已安装"
        right={
          <Btn small onClick={() => go('market')}>
            逛模块市场
          </Btn>
        }
      >
        <div className="ab-module-directory">
          <code className="ab-small">{data.dir}</code>
          <Btn small onClick={() => post('/modules/open').then((r) => toast(r.message))}>
            打开文件夹
          </Btn>
          <a className="ab-btn sm" href={DEVELOPMENT_GUIDE} target="_blank" rel="noreferrer">
            开发指南 llms.txt
          </a>
          <Btn small onClick={copyGuide}>
            复制给大模型
          </Btn>
          <Btn
            small
            kind="ghost"
            onClick={async () => {
              const r = await post('/modules/reload', {})
              setModules(r.list)
              toast(r.message)
            }}
          >
            重新检查
          </Btn>
        </div>
        <Row
          label="安全模式"
          hint="打开后你写的模块一个都不加载，内置的全部恢复。出了问题先开它，看是不是你的模块引起的。"
        >
          <Switch
            on={st.config.safeMode}
            onChange={async (v) => {
              const r = await post('/save', { safeMode: v })
              toast(v ? '安全模式开了：只跑内置模块' : '安全模式关了', 'ok')
              setModules(r.modules)
              reload()
            }}
          />
        </Row>
        {st.config.safeMode ? (
          <div className="ab-note warn">安全模式开着：你写的模块现在都没加载。</div>
        ) : null}
      </Card>
      {fromCommunity.length ? (
        <Card title={'从市场装的（' + fromCommunity.length + '）'}>
          <div>
            {fromCommunity.map((m) => (
              <ModuleRow key={m.id} m={m} {...props} />
            ))}
          </div>
        </Card>
      ) : null}
      {mine.length ? (
        <Card title={'自己写的（' + mine.length + '）'}>
          <div>
            {mine.map((m) => (
              <ModuleRow key={m.id} m={m} {...props} />
            ))}
          </div>
        </Card>
      ) : null}
      <Card title={'内置模块（' + builtin.length + '）'} desc="可在配置页调整设置，启用后生效。">
        <div>
          {builtin.map((m) => (
            <ModuleRow key={m.id} m={m} {...props} />
          ))}
        </div>
      </Card>
    </div>
  )
}

/** 自己写的模块的面板：自动表单 + 模块自己的 panel.js。 */

// saveOverride：不传就照旧直接 POST 保存（模块自己的面板页）；传了就用调用方的保存流程。
// 「生图」页把 dsh-image 嵌进「接口格式」时传草稿保存：那里的一切改动都要跟着「保存设置」一起落盘，
// 否则同一个面板在两处行为不一致（一处即时生效，一处等保存）。
// The style element belongs to the mounted panel. @scope confines selectors to its root.
function usePanelStyle(css: string) {
  const ref = React.useRef(null)
  React.useLayoutEffect(() => {
    if (!ref.current || !css) return
    const style = document.createElement('style')
    style.textContent = '@scope { ' + css + ' }'
    ref.current.append(style)
    return () => style.remove()
  }, [css])
  return ref
}
function ExtPanel({ m, settings, draftSettings, setSettings, toast, reload, go, accounts = [], saveOverride = undefined }) {
  const [Comp, setComp] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    fetch(API + '/modules/panel?id=' + encodeURIComponent(m.id) + '&t=' + Date.now(), { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('读不到 panel.js'))))
      .then((src) => {
        // 接口挂载位置跟服务端一致：内置模块（以及从内置搬出去的）接口在根路径，别的模块在自己 /ext/<id>/ 下。
        // 按老写法一律拼 /ext/<id>，内置模块面板里的 call('/x') 会去请求 /ext/<id>/x，直接 404。
        const base = m.routesAtRoot ? '' : '/ext/' + m.id
        const call = async (p, body) => {
          if (!m.running) return { ok: false, code: 'plugin-disabled', message: '启用插件后可使用此操作。' }
          return body === undefined ? get(base + p) : post(base + p, body)
        }
        const ui = {
          ...(m.id === 'ffmpeg' && { FfmpegPanel: createFfmpegView(call) }),
          usePanelStyle,
          Card,
          Btn,
          Switch,
          Row,
          Empty,
          Select,
          Seg,
          Range,
          Schema,
          schemaDefaults,
          schemaToField,
          schemaToSettings,
          SchemaField,
        }
        const C = new Function('React', 'h', 'ui', 'call', src)(React, h, ui, call)
        if (typeof C !== 'function') throw new Error('panel.js 最后要 return 一个组件（函数）')
        if (alive) setComp(() => C)
      })
      .catch((e) => alive && setErr(e.message))
    return () => {
      alive = false
    }
  }, [m.id, m.startedAt])
  if (err) return <div className="ab-note err">{'面板加载失败：' + err}</div>
  if (!Comp) return <Empty icon="⏳" text="加载中…" />
  const save = async (patch) => {
    if (typeof saveOverride === 'function') return saveOverride(patch)
    const r = await post('/save', { ext: { [m.id]: patch } })
    if (r.ok === false) throw Error(r.message || '保存失败')
    await reload()
    return r
  }
  return (
    <PanelBoundary>
      <div className="ab-plugin-panel">
        <Comp
          running={Boolean(m.running)}
          accounts={accounts.map(({ platform, id, selfId, nickname, nativeActions }) => ({ platform, id, selfId, nickname, nativeActions }))}
          settings={settings}
          draftSettings={draftSettings}
          setSettings={setSettings}
          save={save}
          toast={toast}
          reload={reload}
          go={go}
        />
      </div>
    </PanelBoundary>
  )
}

function installedField(moduleId, field) {
  if (moduleId !== 'shangxueink/qzone' || field.role) return field
  const legacyRoles = { botId: 'qq-bot', windowStart: 'time', windowEnd: 'time' }
  return legacyRoles[field.key] ? { ...field, role: legacyRoles[field.key] } : field
}

function ExtPage({
  st,
  boot = undefined,
  draft,
  setDraft,
  toast,
  reload,
  mod,
  embedded = false,
  instance = undefined,
  go = undefined,
  setVoiceView = undefined,
  activeBotScope = null,
}: {
  st: any
  boot?: any
  draft: any
  setDraft: any
  toast: any
  reload: any
  mod: any
  embedded?: boolean
  instance?: string
  go?: any
  setVoiceView?: any
  activeBotScope?: BotScopeOption | null
}) {
  const m = (st.modules || []).find((x) => x.id === mod)
  if (!m) return <Empty icon="🧩" text="这个模块没在跑了" />
  const settings = { ...(m.defaults || {}), ...((st.config.ext || {})[m.id] || {}) }
  const draftSettings = { ...(m.defaults || {}), ...((draft.ext || {})[m.id] || {}) }
  const supportsBotOverride = m.kind !== 'adapter' && !instance
  const activeBot = supportsBotOverride ? activeBotScope || null : null
  const savedBotOverride = activeBot ? st.config?.botOverrides?.[m.id]?.[activeBot.key]?.config || {} : {}
  const draftBotOverride = activeBot ? draft.botOverrides?.[m.id]?.[activeBot.key]?.config || {} : {}
  const effectiveDraftSettings = activeBot ? { ...draftSettings, ...draftBotOverride } : draftSettings
  const effectiveSavedSettings = activeBot ? { ...settings, ...savedBotOverride } : settings
  const setSettings = (patch) =>
    setDraft((previous) => {
      if (activeBot) {
        const prevOverrides = previous.botOverrides || {}
        const prevPlugin = prevOverrides[m.id] || {}
        const prevEntry = prevPlugin[activeBot.key] || {}
        const nextConfig = { ...(prevEntry.config || {}), ...patch }
        return {
          ...previous,
          botOverrides: {
            ...prevOverrides,
            [m.id]: {
              ...prevPlugin,
              [activeBot.key]: {
                ...(activeBot.adapterInstance ? { adapterInstance: activeBot.adapterInstance } : {}),
                ...(activeBot.platform ? { platform: activeBot.platform } : {}),
                ...(activeBot.botId ? { botId: activeBot.botId } : {}),
                config: nextConfig,
              },
            },
          },
        }
      }
      return {
        ...previous,
        ext: { ...previous.ext, [m.id]: { ...(previous.ext || {})[m.id], ...patch } },
      }
    })
  const resetBotField = (fieldKey: string) => {
    if (!activeBot) return
    setDraft((previous) => {
      const prevOverrides = { ...(previous.botOverrides || {}) }
      const prevPlugin = { ...(prevOverrides[m.id] || {}) }
      const prevEntry = prevPlugin[activeBot.key]
      if (!prevEntry) return previous
      const nextConfig = { ...(prevEntry.config || {}) }
      delete nextConfig[fieldKey]
      delete nextConfig[fieldKey + 'Set']
      if (Object.keys(nextConfig).length) {
        prevPlugin[activeBot.key] = { ...prevEntry, config: nextConfig }
      } else {
        delete prevPlugin[activeBot.key]
      }
      if (Object.keys(prevPlugin).length) prevOverrides[m.id] = prevPlugin
      else delete prevOverrides[m.id]
      return { ...previous, botOverrides: prevOverrides }
    })
  }
  // 实例列表整块替换：数组用点路径写会变成 {"0":…} 对象，不能走 setPath
  const instances = Array.isArray((draft.ext || {})[m.id]?.instances) ? draft.ext[m.id].instances : []
  const setInstances = (next) =>
    setDraft((previous) => ({
      ...previous,
      ext: { ...previous.ext, [m.id]: { ...(previous.ext || {})[m.id], instances: next } },
    }))
  if (instance) {
    const item = instances.find((row) => row.id === instance)
    if (!item) return <Empty text="该实例已移除" />
    const savedInstances = Array.isArray((st.config.ext || {})[m.id]?.instances) ? st.config.ext[m.id].instances : []
    const savedItem = savedInstances.find((row) => row.id === instance)
    const savedValues = { ...settings, ...(savedItem?.config || {}) }
    const values = { ...draftSettings, ...item.config }
    const patch = (changes) =>
      setInstances(instances.map((row) => (row.id === instance ? { ...row, ...changes } : row)))
    const runtime = m.instances?.find((row) => row.id === instance)
    return (
      <Card title="实例配置" className="ab-schema-form">
        <Row label="启用此实例">
          <Switch on={item.enabled !== false} onChange={(enabled) => patch({ enabled })} />
        </Row>
        <ConflictNotice mod={runtime} go={go} />
        <SchemaRows
          requiredLabel="启动时必填" sections={m.configSections}
          fields={(m.settings || []).filter((s) => fieldVisible(s, values))}
          values={values}
          savedFlags={item.config}
          render={(s) => (
            <SchemaField
              moduleId={m.id} instanceId={instance} siblings={values}
              field={installedField(m.id, s)}
              accounts={st.connections}
              saved={item.config?.[s.key + 'Set']}
              value={s.type === 'password' ? item.config?.[s.key] : values[s.key]}
              savedValue={s.type === 'password' ? savedItem?.config?.[s.key] : savedValues[s.key]}
              onChange={(value) => patch({ config: { ...item.config, [s.key]: value } })}
            />
          )}
        />
        {m.id === 'adapter-satori' && (
          <SatoriAccount
            settings={{ ...values, token: item.config?.token }}
            instance={m.id + '@' + instance}
            change={(changes) => patch({ config: { ...item.config, ...changes } })}
          />
        )}
      </Card>
    )
  }
  const field = (s) => (
    <SchemaField
      moduleId={m.id} instanceId={instance} siblings={effectiveDraftSettings}
      field={installedField(m.id, s)}
      accounts={st.connections}
      value={activeBot && s.type === 'password' ? draftBotOverride[s.key] : effectiveDraftSettings[s.key]}
      savedValue={activeBot && s.type === 'password' ? savedBotOverride[s.key] : effectiveSavedSettings[s.key]}
      saved={activeBot && s.type === 'password' ? savedBotOverride[s.key + 'Set'] : effectiveSavedSettings[s.key + 'Set']}
      modifiedOverride={
        activeBot
          ? Boolean(savedBotOverride[s.key + 'Set'] || Object.hasOwn(draftBotOverride, s.key))
          : undefined
      }
      onReset={activeBot ? () => resetBotField(s.key) : undefined}
      onChange={(value) => setSettings({ [s.key]: value })}
    />
  )
  const visible = (m.settings || []).filter((s) => fieldVisible(s, effectiveDraftSettings))
  return (
    <div className="ab-grid">
      {embedded && m.usage && <PluginUsage usage={m.usage} />}
      {m.running &&
        (boot?.pages || [])
          .filter((page) => page.moduleId === m.id)
          .map((page) => (
            <div className="ab-page-launch" key={page.path}>
              <Btn kind="primary" onClick={() => go('page:' + page.path)}>
                {'打开 ' + page.name}
              </Btn>
            </div>
          ))}
      {visible.length > 0 || (m.errors || []).length || (!m.panel && !m.usage) ? (
        <Card
          title={embedded ? m.name : visible.length ? '插件配置' : '插件说明'}
          className="ab-schema-form"
          right={embedded && <code>{m.id}</code>}
        >
          {!visible.length && !m.panel && !m.usage && !m.errors?.length ? (
            <p className="ab-desc">此插件没有可调整的参数。</p>
          ) : null}
          <SchemaRows
            requiredLabel="启动时必填"
            sections={m.configSections}
            fields={visible}
            values={effectiveDraftSettings}
            savedFlags={activeBot ? savedBotOverride : effectiveSavedSettings}
            render={field}
          />
          {m.id === 'asr' && (
            <Btn
              small
              onClick={() => {
                setVoiceView('listen')
                go('voice')
              }}
            >
              去语音页配置识别接口
            </Btn>
          )}
          {m.id === 'adapter-satori' && (
            <SatoriAccount settings={draftSettings} instance={m.id} change={setSettings} />
          )}
          {(m.errors || []).length ? (
            <div className="ab-note err" style={{ marginTop: 8 }}>
              {'最近的报错：' + m.errors[0].message}
            </div>
          ) : null}
        </Card>
      ) : null}
      {m.id === 'http' && <HttpRulesPanel rules={draftSettings.rules || []} modules={st.modules || []}
        onChange={rules => setSettings({ rules })} />}
      {m.panel ? (
        <ExtPanel
          accounts={st.connections}
          key={m.id + m.startedAt + (activeBot ? ':' + activeBot.key : '')}
          m={m}
          settings={effectiveSavedSettings}
          draftSettings={effectiveDraftSettings}
          setSettings={setSettings}
          toast={toast}
          reload={reload}
          go={go}
        />
      ) : null}
    </div>
  )
}

export {
  MOD_STATE,
  ModuleRow,
  CAP_LABEL,
  CATEGORY_LABEL,
  capText,
  marketTimeOf,
  sortMarketModules,
  Market,
  Modules,
  ExtPanel,
  ExtPage,
}
