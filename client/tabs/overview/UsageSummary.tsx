import React from '../../core/ui/react.ts'
import { useEffect, useState } from '../../core/ui/react.ts'
import { DateRange } from './date-range.ts'
import { API } from '../../core/api/api.ts'
import { fmtTokens } from '../../core/ui/format.ts'
import { Btn, Card, Seg } from '../../core/ui/ui.ts'

const choices = [
  ['today', '今日'],
  ['yesterday', '昨日'],
  ['7', '近 7 天'],
  ['custom', '自定义'],
]
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
const exact = (n) => Number(n || 0).toLocaleString('zh-CN')
const hit = (row) => (row.cacheHitRate == null ? '—' : (row.cacheHitRate * 100).toFixed(1) + '%')

export function UsageSummary() {
  const [range, setRange] = useState('today'),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today)
  const [result, setResult] = useState(null),
    [revision, refresh] = useState(0)
  const query = new URLSearchParams({ range, ...(range === 'custom' && { from, to }) }).toString()
  const earliestDate = new Date(today() + 'T00:00:00Z')
  earliestDate.setUTCDate(earliestDate.getUTCDate() - 89)
  const earliest = earliestDate.toISOString().slice(0, 10)
  const invalid = range === 'custom' && (!from || !to || from > to || from < earliest || to > today())
  useEffect(() => {
    if (invalid) return
    const controller = new AbortController()
    fetch(API + '/usage?' + query, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        const value = await r.json()
        if (!r.ok || !value.ok) throw Error(value.message || '读取用量失败')
        if (!controller.signal.aborted) setResult({ query, value })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ query, error: error.message })
      })
    return () => controller.abort()
  }, [query, revision, invalid])
  const value = !invalid && result?.query === query && result.value
  const current = value?.current
  return (
    <Card
      title="Token 用量"
      right={
        <Btn small onClick={() => refresh((n) => n + 1)}>
          刷新
        </Btn>
      }
    >
      <Seg value={range} onChange={setRange} options={choices.map(([value, label]) => ({ value, label }))} />
      {range === 'custom' && (
        <DateRange
          from={from}
          to={to}
          min={earliest}
          max={today()}
          onChange={(a, b) => {
            setFrom(a)
            setTo(b)
          }}
        />
      )}
      {invalid ? (
        <p role="alert">请填写有效的起止日期。</p>
      ) : current ? (
        <div>
          <div className="ab-usage-total" title={exact(current.totalTokens) + ' Tokens'}>
            <strong>{fmtTokens(current.totalTokens)}</strong>
            {' Tokens'}
          </div>
          <p className="ab-muted">
            {exact(current.runs)}
            {' 次调用 · 缓存命中率 '}
            {hit(current)}
          </p>
          {value.writeFailed && <p role="alert">部分用量未能写入本地数据库。</p>}
          <small className="ab-muted">按北京时间统计最近 90 天。输入包含缓存读写。</small>
        </div>
      ) : (
        <p role="status">{(result?.query === query && result.error) || '正在读取用量…'}</p>
      )}
    </Card>
  )
}
