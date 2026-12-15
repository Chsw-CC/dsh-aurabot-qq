import React, { useState } from '../../core/ui/react.ts'
import { fmtTokens } from '../../core/ui/format.ts'

interface Totals {
  runs?: number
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

type Slice = { key: string; label: string; value: number; note?: string; open?: () => void }
type Source = Totals & { key: string; label?: string; open?: () => void }
const palette = [
  '#5470c6',
  '#75bb85',
  '#efb642',
  '#ec7272',
  '#54b8d5',
  '#48a391',
  '#9976cb',
  '#a1acbf',
]

export function distribution(rows: Slice[]) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const visible = rows.filter((row) => row.value > 0)
  const firstSmall = visible.findIndex((row, i) => i >= 1 && row.value / total < 0.035)
  const cut =
    visible.length > 3 && firstSmall >= 0 && firstSmall < visible.length - 1
      ? Math.min(firstSmall, palette.length - 1)
      : visible.length > palette.length
        ? palette.length - 1
        : visible.length
  const slices = visible.slice(0, cut)
  if (cut < visible.length)
    slices.push({
      key: '',
      label: '其他',
      value: visible.slice(cut).reduce((sum, s) => sum + s.value, 0),
    })
  let start = 0
  const arcs = slices.map((row, index) => {
    const length = (100 * row.value) / total
    const angle = ((start + length / 2) * Math.PI) / 50 - Math.PI / 2
    const x = Math.cos(angle)
    const y = Math.sin(angle)
    const arc = { ...row, color: palette[index], x, y, right: x >= 0, line: 108 * y, length, start }
    start += length
    return arc
  })
  for (const side of [true, false]) {
    const labels = arcs.filter((a) => a.right === side).sort((a, b) => a.y - b.y)
    let last = -136
    labels.forEach((a, i) => {
      last = a.line = Math.min(110 - (labels.length - 1 - i) * 26, Math.max(last + 26, a.line))
    })
  }
  return { total, arcs }
}

function UsagePlot({
  title,
  modes,
  footer,
}: {
  title: string
  modes: { label: string; unit: string; rows: Slice[] }[]
  footer: string
}) {
  const [mode, select] = useState(0)
  const [hover, highlight] = useState(null)
  const [pinned, pin] = useState(null)
  const { rows, unit } = modes[mode]
  const { total, arcs } = distribution(rows)
  const key = hover ?? pinned
  const focus = rows.find((r) => r.key === key) ?? arcs.find((a) => a.key === key)
  const active =
    arcs.find((a) => a.key === key) || (focus?.value ? arcs.find((a) => !a.key) : undefined)
  const toggle = (id: string) => {
    highlight(null)
    pin(id === pinned ? null : id)
  }
  return (
    <section className="ab-plot" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <div>
          {modes.map((m, i) => (
            <button
              type="button"
              key={m.label}
              aria-pressed={mode === i}
              onClick={() => {
                select(i)
                pin(null)
                highlight(null)
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      </header>
      <figure onMouseLeave={() => highlight(null)}>
        <svg viewBox="-220 -124 440 248" aria-hidden="true">
          <circle r="74" fill="none" stroke="var(--t-line)" strokeWidth="39" />
          {arcs.map((a) => {
            const side = a.right ? 1 : -1
            const label = a.label
            const short =
              Array.from(label).length > 5 ? Array.from(label).slice(0, 4).join('') + '…' : label
            return (
              <g
                key={a.key}
                onMouseEnter={() => highlight(a.key)}
                onClick={() => toggle(a.key)}
                opacity={active && active !== a ? 0.55 : 1}
              >
                <title>
                  {a.label} · {exact(a.value)} {unit} · {share(a.value, total)}
                </title>
                <circle
                  r="74"
                  pathLength="100"
                  fill="none"
                  transform="rotate(-90)"
                  stroke={a.color}
                  strokeWidth={active === a ? 45 : 39}
                  strokeDasharray={a.length + ' ' + (100 - a.length)}
                  strokeDashoffset={-a.start}
                />
                <polyline
                  points={[
                    [93 * a.x, 93 * a.y],
                    [104 * a.x, 104 * a.y],
                    [side * 114, a.line],
                    [side * 123, a.line],
                  ].join(' ')}
                  fill="none"
                  stroke={a.color}
                  strokeWidth="1.3"
                />
                <text
                  x={side * 128}
                  y={a.line + 5}
                  textAnchor={a.right ? 'start' : 'end'}
                  onClick={
                    a.open
                      ? (event) => {
                          event.stopPropagation()
                          a.open()
                        }
                      : undefined
                  }
                >
                  {short}
                </text>
              </g>
            )
          })}
        </svg>
        <figcaption>
          <strong>{fmtTokens(focus?.value ?? total)}</strong>
          <span>{focus ? share(focus.value, total) : total ? unit : '暂无记录'}</span>
        </figcaption>
      </figure>
      <div className="ab-plot-caption">
        {focus
          ? focus.label +
            ' · ' +
            exact(focus.value) +
            ' ' +
            unit +
            (focus.note ? ' · ' + focus.note : '')
          : footer}
      </div>
      <div className="ab-plot-list" onMouseLeave={() => highlight(null)}>
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            title={[row.label, row.note].filter(Boolean).join(' · ')}
            aria-pressed={row.open ? undefined : pinned === row.key}
            aria-label={
              row.open ? '打开' + row.label + '配置，' + exact(row.value) + ' ' + unit : undefined
            }
            data-link={row.open ? true : undefined}
            data-active={focus === row || undefined}
            onFocus={() => highlight(row.key)}
            onBlur={() => highlight(null)}
            onMouseEnter={() => highlight(row.key)}
            onClick={row.open || (() => toggle(row.key))}
          >
            <i
              style={{ background: arcs.find((a) => a.key === row.key)?.color || palette.at(-1) }}
            />
            <span>{row.label}</span>
            <b>{exact(row.value)}</b>
            <small>{share(row.value, total)}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

export function UsageBreakdown({
  totals,
  rows,
  hitRate,
  chatParts,
}: {
  chatParts?: Record<string, number>
  totals: Totals
  rows: Source[]
  hitRate: string
}) {
  const slices = usageSlices(totals)
  const sources = (calls: boolean) =>
    rows
      .map((r) => ({
        key: r.key,
        label: r.label || r.key,
        open: r.open,
        value: count(calls ? r.runs : r.totalTokens),
        note: calls ? exact(count(r.totalTokens)) + ' Token' : exact(count(r.runs)) + ' 次调用',
      }))
      .sort((a, b) => b.value - a.value)
  return (
    <div className="ab-usage-plots">
      <UsagePlot
        title="Token 构成"
        footer={'输入缓存命中率 ' + hitRate}
        modes={[
          { label: '全部', unit: 'Token', rows: slices },
          { label: '输入', unit: '输入 Token', rows: slices.slice(0, 2) },
        ]}
      />
      <UsagePlot
        title="插件占比"
        footer={rows.length + ' 个来源 · ' + exact(count(totals.runs)) + ' 次调用'}
        modes={[
          { label: '用量', unit: 'Token', rows: sources(false) },
          { label: '调用', unit: '次调用', rows: sources(true) },
        ]}
      />
      {chatParts && <ChatDetails parts={chatParts} />}
    </div>
  )
}

const partLabels = {
  system: '系统提示词',
  persona: '人设提示词',
  speakers: '群友与私聊发言',
  history: '历史回复',
  tools: '工具定义与结果',
  other: '其他上下文',
  unknown: '未细分输入',
  output: '模型输出',
}

function ChatDetails({ parts }: { parts: Record<string, number> }) {
  const rows = Object.entries(partLabels)
    .map(([key, label], i) => ({
      key,
      label,
      value: count(parts[key]),
      color: palette[i],
    }))
    .filter((row) => row.value)
  const total = rows.reduce((n, row) => n + row.value, 0)
  if (!total) return null
  return (
    <section className="ab-plot ab-chat-parts" aria-label="聊天用量明细">
      <header>
        <strong>聊天用量明细</strong>
        <span>{exact(total)} Token</span>
      </header>
      <div className="ab-part-bar" aria-hidden="true">
        {rows.map((row) => (
          <i key={row.key} style={{ background: row.color, flex: row.value }} />
        ))}
      </div>
      <dl>
        {rows.map((row) => (
          <div key={row.key}>
            <dt>
              <i style={{ background: row.color }} />
              {row.label}
            </dt>
            <dd>
              {exact(row.value)}
              <small>{share(row.value, total)}</small>
            </dd>
          </div>
        ))}
      </dl>
      <small>
        已计入上方的聊天用量。输入按请求中的文本占比估算，含缓存。缺少上下文的记录归入未细分输入。
      </small>
    </section>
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
