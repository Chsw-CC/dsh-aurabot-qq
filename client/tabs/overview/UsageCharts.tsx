import React from '../../core/ui/react.ts'
import { fmtTokens } from '../../core/ui/format.ts'

interface Totals {
  promptTokens?: number
  completionTokens?: number
  cachedTokens?: number
  cacheWriteTokens?: number
  totalTokens?: number
}
const count = (n: unknown) => Math.max(0, Number(n) || 0)
const exact = (n: number) => n.toLocaleString('zh-CN')
const share = (part: number, whole: number) =>
  whole ? ((part / whole) * 100).toFixed(part / whole < 0.1 ? 1 : 0) + '%' : '—'

export function usageSlices(t: Totals) {
  const cached = count(t.cachedTokens)
  const fresh = Math.max(0, count(t.promptTokens) - cached)
  const output = count(t.completionTokens)
  return [
    { key: 'cached', label: '缓存命中', value: cached },
    {
      key: 'fresh',
      label: '未命中输入',
      value: fresh,
      note: count(t.cacheWriteTokens) ? '其中写入缓存 ' + fmtTokens(t.cacheWriteTokens) : '',
    },
    { key: 'output', label: '输出', value: output },
  ]
}

const R = 15.9155
export function TokenDonut({
  totals,
  runs,
  hitRate,
}: {
  totals: Totals
  runs: number
  hitRate: string
}) {
  const slices = usageSlices(totals)
  const total = slices.reduce((sum, s) => sum + s.value, 0)

  const gap = slices.filter((s) => s.value > 0).length > 1 ? 1.2 : 0
  let offset = 25
  const arcs = slices.map((s) => {
    const length = total ? Math.max(s.value ? 0.8 : 0, (s.value / total) * 100 - gap) : 0
    const arc = { ...s, length, offset }
    offset -= total ? (s.value / total) * 100 : 0
    return arc
  })
  return (
    <div className="ab-usage-mix">
      <figure className="ab-usage-donut" aria-label={'Token 构成，共 ' + exact(total)}>
        <svg viewBox="0 0 42 42" role="img" aria-hidden="true">
          <circle className="ab-usage-track" cx="21" cy="21" r={R} />
          {arcs.map((a) =>
            a.length > 0 ? (
              <circle
                key={a.key}
                className="ab-usage-arc"
                data-slice={a.key}
                cx="21"
                cy="21"
                r={R}
                strokeDasharray={a.length + ' ' + (100 - a.length)}
                strokeDashoffset={a.offset}
              >
                <title>
                  {a.label + ' ' + exact(a.value) + '（' + share(a.value, total) + '）'}
                </title>
              </circle>
            ) : null,
          )}
        </svg>
        <figcaption>
          <strong title={exact(total) + ' Tokens'}>{fmtTokens(total)}</strong>
          <span>Tokens</span>
        </figcaption>
      </figure>
      <div className="ab-usage-side">
        <ul className="ab-usage-legend">
          {slices.map((s) => (
            <li key={s.key} data-slice={s.key}>
              <i aria-hidden />
              <span>
                {s.label}
                {s.note ? <small>{s.note}</small> : null}
              </span>
              <b title={exact(s.value)}>{fmtTokens(s.value)}</b>
              <em>{share(s.value, total)}</em>
            </li>
          ))}
        </ul>
        <p className="ab-usage-meta">{exact(runs) + ' 次调用 · 缓存命中率 ' + hitRate}</p>
      </div>
    </div>
  )
}

const DAY = 86400000
export function dayKeys(from: string, to: string) {
  const keys: string[] = []
  for (
    let at = Date.parse(from + 'T00:00:00Z'), end = Date.parse(to + 'T00:00:00Z');
    at <= end && keys.length < 400;
    at += DAY
  )
    keys.push(new Date(at).toISOString().slice(0, 10))
  return keys
}

export function DailyColumns({
  keys,
  byDay,
  selected,
  today,
}: {
  keys: string[]
  byDay: Array<{ key: string; totalTokens: number }>
  selected: Set<string>
  today: string
}) {
  const values = new Map((byDay || []).map((row) => [row.key, count(row.totalTokens)]))
  const days = keys.map((key) => ({ key, value: values.get(key) || 0 }))
  const max = Math.max(0, ...days.map((d) => d.value))
  const label = (key: string) =>
    key === today ? '今天' : Number(key.slice(5, 7)) + '/' + Number(key.slice(8))

  const marks =
    days.length <= 10 ? null : new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])
  return (
    <figure className="ab-usage-days" aria-label="逐日 Token 用量">
      <ol
        style={{ gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))' }}
        data-dense={days.length > 14 || undefined}
      >
        {days.map((d, i) => (
          <li
            key={d.key}
            data-on={selected.has(d.key) || undefined}
            tabIndex={0}
            aria-label={d.key + '：' + exact(d.value) + ' Tokens'}
          >
            <span className="ab-usage-bar">
              <i
                style={{
                  height: max ? Math.max(d.value ? 3 : 0, (d.value / max) * 100) + '%' : '0%',
                }}
              />
              <b className="ab-usage-tip">{fmtTokens(d.value)}</b>
            </span>
            <small aria-hidden>{!marks || marks.has(i) ? label(d.key) : ''}</small>
          </li>
        ))}
      </ol>
      {!max ? <figcaption>这段时间还没有用量</figcaption> : null}
    </figure>
  )
}
