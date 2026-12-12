import React from '../../core/ui/react.ts'
import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { DateRange } from './date-range.ts'
import { API, CACHE_TTL } from '../../core/api/api.ts'
import { Btn, Card, Seg } from '../../core/ui/ui.ts'
import { DailyColumns, TokenDonut, dayKeys } from './UsageCharts.tsx'
import styles from './usage.css'

const choices = [
  ['today', '今日'],
  ['yesterday', '昨日'],
  ['7', '近 7 天'],
  ['custom', '自定义'],
]
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
const hit = (row) => (row.cacheHitRate == null ? '—' : (row.cacheHitRate * 100).toFixed(1) + '%')

function ChatContextUsage({ sample }) {
  const number = (n: number) => n.toLocaleString('zh-CN')
  const time =
    sample &&
    new Date(sample.at).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  return (
    <section className="ab-usage-context" aria-label="最近一次聊天请求">
      <header>
        <strong>最近一次聊天请求</strong>
        {sample && <time dateTime={new Date(sample.at).toISOString()}>{time}</time>}
      </header>
      {sample ? (
        <>
          <dl>
            <div>
              <dt>已注册工具</dt>
              <dd>{number(sample.registered)}</dd>
            </div>
            <div>
              <dt>本次提供工具</dt>
              <dd>{number(sample.available)}</dd>
            </div>
            <div>
              <dt>工具占输入</dt>
              <dd>{sample.toolShare == null ? '—' : (sample.toolShare * 100).toFixed(1) + '%'}</dd>
            </div>
            <div>
              <dt>工具定义</dt>
              <dd>{number(sample.toolTokens)}</dd>
            </div>
            <div>
              <dt>系统提示词</dt>
              <dd>{number(sample.systemTokens)}</dd>
            </div>
            <div>
              <dt>聊天记录</dt>
              <dd>{number(sample.messageTokens)}</dd>
            </div>
            {sample.eligible != null && (
              <>
                <div>
                  <dt>符合条件</dt>
                  <dd>{number(sample.eligible)}</dd>
                </div>
                <div>
                  <dt>常驻工具</dt>
                  <dd>{number(sample.resident)}</dd>
                </div>
                <div>
                  <dt>按需工具</dt>
                  <dd>{number(sample.deferred)}</dd>
                </div>
                <div>
                  <dt>按需已加载</dt>
                  <dd>{number(sample.loaded)}</dd>
                </div>
                <div>
                  <dt>概览 Token</dt>
                  <dd>{number(sample.summaryTokens)}</dd>
                </div>
                <div>
                  <dt>{sample.savedTokens < 0 ? '多用' : '节省'} Token</dt>
                  <dd>{number(Math.abs(sample.savedTokens))}</dd>
                </div>
              </>
            )}
          </dl>
          <small className="ab-muted">
            工具仅统计 AuraBot 已声明或已识别的工具。输入约 {number(sample.inputTokens)}{' '}
            Token，含本轮消息及其他工具定义，按文本估算。
            {sample.eligible != null &&
              '本次提供包含加载入口。节省量按同一请求全量提供工具估算，已扣除入口与概览，不含后续请求。'}
          </small>
        </>
      ) : (
        <small className="ab-muted">启动后的首次聊天请求会在这里显示。</small>
      )}
    </section>
  )
}

export function UsageSummary() {
  const [range, setRange] = useState('today'),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today)
  const [result, setResult] = useState(null),
    [failure, setFailure] = useState(null),
    [revision, refresh] = useState(0)

  const query = range === 'custom' ? new URLSearchParams({ range, from, to }).toString() : 'range=7'
  const lastReport = useRef(null)
  const day = today()
  const earliestDate = new Date(day + 'T00:00:00Z')
  earliestDate.setUTCDate(earliestDate.getUTCDate() - 89)
  const earliest = earliestDate.toISOString().slice(0, 10)
  const invalid = range === 'custom' && (!from || !to || from > to || from < earliest || to > day)
  useEffect(() => {
    if (invalid) return
    setFailure(null)
    const last = lastReport.current

    if (
      range !== 'custom' &&
      last?.day === day &&
      last.query === query &&
      last.revision === revision &&
      Date.now() - last.at < CACHE_TTL
    )
      return
    const controller = new AbortController()
    fetch(API + '/usage?' + query, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        const value = await r.json()
        if (!r.ok || !value.ok) throw Error(value.message || '读取用量失败')
        if (controller.signal.aborted) return
        lastReport.current = { day, query, revision, at: Date.now() }
        setResult({ query, day, value })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailure({ query, day, message: error.message })
      })
    return () => controller.abort()
  }, [query, range, day, revision, invalid])
  const value = result?.day === day ? result.value : undefined
  const current =
    range === 'custom'
      ? result?.query === query && value?.current
      : value?.ranges[range === '7' ? 'last7' : range]
  const error = failure?.day === day && failure.query === query && failure.message

  const yesterday = dayKeys(earliest, day).at(-2) || day
  const keys =
    range === 'custom'
      ? invalid
        ? []
        : dayKeys(from, to)
      : dayKeys(dayKeys(earliest, day).at(-7) || day, day)
  const selected = new Set(range === 'today' ? [day] : range === 'yesterday' ? [yesterday] : keys)
  const byDay = result?.query === query && value?.current?.byDay
  return (
    <Card
      title="Token 用量"
      className="ab-usage"
      right={
        <Btn small onClick={() => refresh((n) => n + 1)}>
          刷新
        </Btn>
      }
    >
      <style>{styles}</style>
      <Seg
        value={range}
        onChange={setRange}
        options={choices.map(([value, label]) => ({ value, label }))}
      />
      {range === 'custom' && (
        <DateRange
          from={from}
          to={to}
          min={earliest}
          max={day}
          onChange={(a, b) => {
            setFrom(a)
            setTo(b)
          }}
        />
      )}
      {invalid ? (
        <p role="alert">请填写有效的起止日期。</p>
      ) : current ? (
        <div className="ab-usage-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,310px),1fr))',
              gap: 16,
            }}
          >
            <TokenDonut totals={current} runs={current.runs || 0} hitRate={hit(current)} />
            {result?.query === query && (
              <Sources
                rows={(range === '7' ? value.current : current)?.byModule || []}
                total={current.totalTokens}
              />
            )}
          </div>
          {byDay ? (
            <DailyColumns keys={keys} byDay={byDay} selected={selected} today={day} />
          ) : null}
          {value.writeFailed && <p role="alert">部分用量未能写入本地数据库。</p>}
          <small className="ab-muted">按北京时间统计最近 90 天。输入包含缓存读写。</small>
        </div>
      ) : (
        !error && <p role="status">正在读取用量…</p>
      )}
      {!invalid && error && <p role="alert">{error}</p>}
      {value && <ChatContextUsage sample={value.latestContext} />}
    </Card>
  )
}

function Sources({ rows, total }) {
  if (!total || !rows.length) return null
  let at = 0
  const slices = rows.map(({ key, runs, totalTokens }, i) => {
    const color = 'hsl(' + Math.round((i * 137.508 + 203) % 360) + ' 58% 52%)'
    const from = at
    const share = (100 * totalTokens) / total
    at += share
    return { key, runs, totalTokens, color, share, stop: color + ' ' + from + '% ' + at + '%' }
  })
  return (
    <section aria-label="各插件 Token 用量">
      <b>调用来源占比</b>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 12 }}>
        <div
          aria-hidden="true"
          style={{
            flex: '0 0 92px',
            height: 92,
            borderRadius: '50%',
            background: 'conic-gradient(' + slices.map((s) => s.stop).join(',') + ')',
            maskImage: 'radial-gradient(circle, transparent 43%, black 45%)',
          }}
        />
        <div style={{ flex: 1, minWidth: 0, maxHeight: 170, overflow: 'auto' }}>
          {slices.map((s) => (
            <div
              key={s.key}
              style={{
                borderLeft: '3px solid ' + s.color,
                paddingLeft: 8,
                marginBottom: 8,
                overflowWrap: 'anywhere',
              }}
            >
              {s.key} · {s.share.toFixed(1)}%
              <div className="ab-muted ab-small">
                {s.totalTokens.toLocaleString()} Token · {s.runs.toLocaleString()} 次
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
