import React, { useState, useEffect, Fragment } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { getPath, setPath, timeAgo } from '../../../../client/core/ui/format.ts'
import { Btn, Card, Empty, Row, Select, Switch, cx, useField } from '../../../../client/core/ui/ui.ts'

// 「目的机制」状态卡：链路计数、驱力条、目标假设、载体与节奏。数据走 /panel/purpose/* 代理（模块缺新接口时降级提示）。
const DRIVE_LABELS = {
  play: '玩闹',
  learn: '学习',
  install: '安装',
  connect: '陪伴',
  care: '关心',
  share: '分享',
  identity: '自我',
  create: '创作',
  consume: '体验',
}

// 情绪图标：只为「上一轮的情绪」这一行做展示兜底。真正的图标/名字来自用户配的心情项
// （st.mood.emotionsItems 与 status.lastEmotionLabel），这里只是没配图标时的形状提示。
const EMOTION_ICONS = {
  curious: '🤔',
  excited: '🤩',
  lonely: '😔',
  envious: '😒',
  worried: '😟',
  proud: '😌',
  affectionate: '🥰',
  bored: '😐',
  amused: '😄',
  content: '😊',
}

const GOAL_OWNER_LABELS = { self: '自己', owner: '主人', member: '群友', media: '媒体' }

const PACING_PRESETS = [
  { label: '轻声问候', idleMinutes: 180, minIntervalMinutes: 180, maxIntervalMinutes: 360, maxPerDay: 1 },
  { label: '日常陪伴', idleMinutes: 40, minIntervalMinutes: 60, maxIntervalMinutes: 180, maxPerDay: 3 },
  { label: '常来聊天', idleMinutes: 10, minIntervalMinutes: 30, maxIntervalMinutes: 90, maxPerDay: 6 },
]

function PurposeStatus({ target, toast }) {
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState('')
  const [preview, setPreview] = useState(null)
  const load = () =>
    get(
      '/panel/purpose/status' + (target ? '?target=' + encodeURIComponent(JSON.stringify(target)) : ''),
    ).then((r) => {
      if (!r.ok) return
      setD(r)
    })
  useEffect(() => {
    load()
    const t = setInterval(load, 10000)
    return () => {
      clearInterval(t)
    }
  }, [])
  const p = d && d.purpose
  if (!p) return null
  const s = p.status || {}
  const drives = Object.entries((s.drives || {}) as Record<string, number>)
    .sort((a, b) => (b[1] || 0) - (a[1] || 0))
    .slice(0, 5)
  const goals = ((s.goals || []) as any[]).slice(0, 3)
  const chain = [
    ['素材', s.materialCount],
    ['观察', s.observationCount],
    ['目标假设', s.goalCount],
    ['候选', s.candidateCount],
    ['今日', (s.countToday ?? p.count) + '/' + (s.dailyMax ?? p.dailyMax ?? '?')],
  ]
  return (
    <Card
      title="本次会话的活动"
      collapsible
      defaultOpen={false}
      desc="查看当前账号在这个私聊中准备的话题和最近的活动。"
    >
      {p.enabled ? (
        <div className="ab-flex" style={{ gap: 8, flexWrap: 'wrap', margin: '4px 0 10px' }}>
          {chain.map(([l, n]) => (
            <div key={l} className="ab-card" style={{ flex: '1 1 90px', padding: '8px 10px' }}>
              <div className="ab-muted ab-small">{l}</div>
              <b>{n == null ? '—' : n}</b>
            </div>
          ))}
        </div>
      ) : null}
      {p.enabled && drives.length ? (
        <Row label="驱力" hint="越高越想说这类话题">
          <div style={{ flex: 1, minWidth: 180 }}>
            {drives.map(([k, v]) => (
              <div key={k} className="ab-flex" style={{ marginBottom: 3 }}>
                <span className="ab-small" style={{ width: 42, flexShrink: 0 }}>
                  {DRIVE_LABELS[k] || k}
                </span>
                <div className="ab-mood" style={{ flex: 1 }}>
                  <i style={{ width: Math.round((Number(v) || 0) * 100) + '%' }} />
                </div>
                <span className="ab-muted ab-small" style={{ width: 34, textAlign: 'right' }}>
                  {Math.round((Number(v) || 0) * 100) + '%'}
                </span>
              </div>
            ))}
          </div>
        </Row>
      ) : null}
      {p.enabled ? (
        <Row label="上一轮的情绪" hint="这轮主动搭话时她的情绪（影响措辞的强弱）；跨轮的心情在「心情」页">
          <span className="ab-muted ab-small">
            {s.lastEmotionLabel
              ? (EMOTION_ICONS[s.lastEmotion] || '💭') +
                ' ' +
                s.lastEmotionLabel +
                (s.lastEmotionText ? ' · ' + s.lastEmotionText : '')
              : '还没有记录'}
          </span>
        </Row>
      ) : null}
      {p.enabled && s.lastText ? (
        <div className="ab-note" style={{ marginTop: -6 }}>
          {'上次说：「' + s.lastText + '」'}
        </div>
      ) : null}
      {p.enabled && goals.length ? (
        <div className="ab-list" style={{ margin: '8px 0' }}>
          {goals.map((g, i) => (
            <div key={g.id || i} className="ab-li">
              <div className="meta">
                {(g.ownerLabel || GOAL_OWNER_LABELS[g.owner] || g.owner || '?') +
                  ' · 置信 ' +
                  Math.round((g.confidence || 0) * 100) +
                  '% · 风险 ' +
                  Math.round((g.risk || 0) * 100) +
                  '%' +
                  (g.status ? ' · ' + g.status : '')}
              </div>
              <div className="body">{g.intent || g.object || '（没写意图）'}</div>
            </div>
          ))}
        </div>
      ) : null}
      {p.enabled && (s.nextFireText || s.lastOutcome) ? (
        <Row
          label="下次 / 上轮"
          hint={'上轮结果：' + (s.lastOutcome || '—') + (s.lastPurpose ? '（' + s.lastPurpose + '）' : '')}
        >
          <span className="ab-muted ab-small">{s.nextFireText || '待排'}</span>
        </Row>
      ) : null}
      <div className="ab-flex" style={{ marginTop: 10 }}>
        <Btn
          small
          disabled={!target || !p.available || !p.enabled || !!busy}
          onClick={async () => {
            setBusy('preview')
            setPreview(null)
            try {
              const r = await post('/panel/purpose/preview', { target })
              setPreview(r)
              if (!r.ok) toast(r.message || '没成功', 'err')
            } catch (e) {
              toast(e.message)
            } finally {
              setBusy('')
            }
          }}
        >
          {busy === 'preview' ? '预览中…' : '预览这一轮（零副作用）'}
        </Btn>
      </div>
      {preview && preview.ok && preview.result ? (
        <div className="ab-note" style={{ marginTop: 8 }}>
          {(() => {
            const r = preview.result
            const head =
              r.selected && r.selected.text
                ? '这轮会想说：「' + r.selected.text + '」'
                : '这轮没选出目的（素材还不够，或都试过了）'
            const cand = (r.candidates || [])
              .slice(0, 3)
              .map(
                (c) =>
                  '· ' +
                  (c.text || c.action || c.need) +
                  '（置信 ' +
                  Math.round((c.confidence || 0) * 100) +
                  '%）',
              )
              .join('\n')
            return (
              <div style={{ whiteSpace: 'pre-wrap' }}>
                {head}
                {cand ? '\n候选：\n' + cand : ''}
                {r.stats
                  ? '\n素材 ' +
                    (r.stats.selected ?? r.stats.total ?? '?') +
                    ' 条，驱力 top：' +
                    Object.entries((r.drives || {}) as Record<string, number>)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 3)
                      .map(([k]) => DRIVE_LABELS[k] || k)
                      .join('、')
                  : ''}
              </div>
            )
          })()}
        </div>
      ) : null}
    </Card>
  )
}

// 「主动发言出站策略」卡片：档位、引擎状态、拦截统计。数据走 /panel/outbound-policy，
// 后端已把机器值翻成中文（view 字段），前端只管排版，不另维护翻译表。
function OutboundPolicy({ toast }) {
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState('')
  const load = () =>
    get('/panel/outbound-policy').then((r) => {
      if (r.ok) setD(r.view)
    })
  useEffect(() => {
    load()
    const t = setInterval(load, 10000)
    return () => {
      clearInterval(t)
    }
  }, [])
  if (!d) return null
  const save = (patch, key) => async () => {
    setBusy(key)
    try {
      const r = await post('/panel/outbound-policy', patch)
      if (!r.ok) toast(r.message || '没保存上', 'err')
      else {
        setD(r.view)
        toast('保存好了', 'ok')
      }
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy('')
    }
  }
  const toneColor = d.tone === 'ok' ? '#2e7d32' : d.tone === 'bad' ? '#c62828' : '#ef6c00'
  return (
    <Card
      title="插件主动推送策略 · 所有账号"
      collapsible
      defaultOpen={false}
      desc="控制插件自行向主人推送内容时是否需要审核。聊天中发送 B 站链接后的内容解析和上下文由对应插件配置。"
    >
      <div
        className="ab-card"
        style={{ padding: '10px 12px', marginBottom: 10, borderLeft: '3px solid ' + toneColor }}
      >
        <b style={{ color: toneColor }}>{d.headline}</b>
        <div className="ab-muted ab-small" style={{ marginTop: 4, lineHeight: 1.6 }}>
          {d.summary}
        </div>
      </div>
      <Row label="纳管档位" hint={d.tierHint}>
        <Select
          value={d.tier}
          options={(d.tiers || []).map((t) => ({ value: t.value, label: t.label }))}
          onChange={(v) => save({ tier: v }, 'tier')()}
        />
      </Row>
      <div className="ab-muted ab-small" style={{ margin: '-4px 0 8px 2px' }}>
        {d.tierLabel}
      </div>
      <Row label="谁来判该不该说" hint="自动 = 用当前就绪的那个引擎">
        <Select
          value={d.activeMode}
          options={(d.activeOptions || []).map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => save({ activePolicy: v }, 'active')()}
        />
      </Row>
      {d.sources && d.sources.length ? (
        <div className="ab-list" style={{ margin: '6px 0' }}>
          {d.sources.map((s) => (
            <div key={s.name} className="ab-li">
              <div className="meta">
                {s.title + ' · ' + s.stateLabel + (s.reason ? ' · ' + s.reason : '')}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ab-note">
          还没有可用的引擎：请先打开「主动搭话」或「目的引擎」，否则没人来决定该不该说。
        </div>
      )}
      {d.stats && d.stats.length ? (
        <div className="ab-flex" style={{ gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
          {d.stats.map((s) => (
            <div
              key={s.label}
              className="ab-card"
              style={{ flex: '1 1 88px', padding: '8px 10px' }}
              title={s.hint}
            >
              <div className="ab-muted ab-small">{s.label}</div>
              <b>{s.value}</b>
            </div>
          ))}
        </div>
      ) : null}
      {d.ledger && d.ledger.length ? (
        <Row label="投递账本" hint="由宿主代发的条目当前分布">
          <span className="ab-muted ab-small">
            {d.ledger.map((x) => x.label + ' ' + x.count).join(' · ')}
          </span>
        </Row>
      ) : null}
    </Card>
  )
}

export { PACING_PRESETS, PurposeStatus, OutboundPolicy }
