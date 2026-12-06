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
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
const hit = (row) => (row.cacheHitRate == null ? '—' : (row.cacheHitRate * 100).toFixed(1) + '%')

export function UsageSummary() {
  const [range, setRange] = useState('today'),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today)
  const [result, setResult] = useState(null),
    [failure, setFailure] = useState(null),
    [revision, refresh] = useState(0)
  // 每份用量报告都包含所有预设区间的汇总；预设统一按近 7 天查（顺带拿到逐日明细画柱），只有自定义区间需要单独查询。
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
    // 预设之间切换共用同一份报告；从自定义切回来要重新拿近 7 天那份
    if (range !== 'custom' && last?.day === day && last.query === query && last.revision === revision && Date.now() - last.at < CACHE_TTL) return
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
  const current = range === 'custom'
    ? (result?.query === query && value?.current)
    : value?.ranges[range === '7' ? 'last7' : range]
  const error = failure?.day === day && failure.query === query && failure.message
  // 柱子：预设看最近 7 天并点亮所选那几天；自定义就画所选的整段
  const yesterday = dayKeys(earliest, day).at(-2) || day
  const keys = range === 'custom' ? (invalid ? [] : dayKeys(from, to)) : dayKeys(dayKeys(earliest, day).at(-7) || day, day)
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
      <Seg value={range} onChange={setRange} options={choices.map(([value, label]) => ({ value, label }))} />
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
          <TokenDonut totals={current} runs={current.runs || 0} hitRate={hit(current)} />
          {byDay ? <DailyColumns keys={keys} byDay={byDay} selected={selected} today={day} /> : null}
          {value.writeFailed && <p role="alert">部分用量未能写入本地数据库。</p>}
          <small className="ab-muted">按北京时间统计最近 90 天。输入包含缓存读写。</small>
        </div>
      ) : (
        !error && <p role="status">正在读取用量…</p>
      )}
      {!invalid && error && <p role="alert">{error}</p>}
    </Card>
  )
}
