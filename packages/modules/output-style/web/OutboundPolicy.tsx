import React, { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { Card, Row, Select } from '../../../../client/core/ui/ui.ts'

export function OutboundPolicy({ toast }) {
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
