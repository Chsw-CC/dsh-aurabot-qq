import React from '../../core/ui/react.ts'
import { useRef, useState } from '../../core/ui/react.ts'

const iso = (date: Date) => date.toISOString().slice(0, 10)
function shift(date: string, days: number) {
  const time = new Date(date + 'T00:00:00Z')
  time.setUTCDate(time.getUTCDate() + days)
  return iso(time)
}
function monthStart(month: string, offset: number) {
  const time = new Date(month + '-01T00:00:00Z')
  time.setUTCMonth(time.getUTCMonth() + offset)
  return iso(time)
}

export function DateRange({ from, to, min, max, onChange }) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(from.slice(0, 7))
  const [start, setStart] = useState(from),
    [end, setEnd] = useState(to)
  const [selectEnd, setSelectEnd] = useState(false)
  const trigger = useRef(null),
    grid = useRef(null)
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  const select = (day: string) => {
    if (!selectEnd) {
      setStart(day)
      setEnd(day)
      setSelectEnd(true)
    } else {
      setStart(day < start ? day : start)
      setEnd(day < start ? start : day)
      setSelectEnd(false)
    }
  }
  const first = monthStart(month, 0)
  const firstCell = shift(first, -((new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7))
  const cells =
    Math.ceil((Date.parse(monthStart(month, 1)) - Date.parse(firstCell)) / (7 * 86400000)) * 7
  return (
    <div
      className="ab-calendar"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    >
      <button
        ref={trigger}
        className="ab-btn"
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (open) return close()
          setMonth(from.slice(0, 7))
          setStart(from)
          setEnd(to)
          setSelectEnd(false)
          setOpen(true)
        }}
      >
        {from + '  —  ' + to}
        <span aria-hidden>⌄</span>
      </button>
      {open && (
        <section className="ab-calendar-sheet" aria-label="选择日期范围">
          <div className="ab-calendar-head">
            <button
              type="button"
              aria-label="上个月"
              disabled={month <= min.slice(0, 7)}
              onClick={() => setMonth(monthStart(month, -1).slice(0, 7))}
            >
              ‹
            </button>
            <strong aria-live="polite">
              {first.slice(0, 4) + ' 年 ' + Number(first.slice(5, 7)) + ' 月'}
            </strong>
            <button
              type="button"
              aria-label="下个月"
              disabled={month >= max.slice(0, 7)}
              onClick={() => setMonth(monthStart(month, 1).slice(0, 7))}
            >
              ›
            </button>
          </div>
          <div className="ab-calendar-grid" ref={grid}>
            {Array.from('一二三四五六日', (text) => (
              <small key={text}>{text}</small>
            ))}
            {Array.from({ length: cells }, (_, i) => {
              const day = shift(firstCell, i)
              if (!day.startsWith(month)) return <span key={day} />
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={day}
                  aria-pressed={day >= start && day <= end}
                  disabled={day < min || day > max}
                  data-boundary={day === start || day === end}
                  onKeyDown={(e) => {
                    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
                    if (!n) return
                    e.preventDefault()
                    const next = shift(day, n)
                    if (next < min || next > max) return
                    setMonth(next.slice(0, 7))
                    requestAnimationFrame(() =>
                      grid.current?.querySelector('[aria-label="' + next + '"]')?.focus(),
                    )
                  }}
                  onClick={() => select(day)}
                >
                  {String(Number(day.slice(8)))}
                </button>
              )
            })}
          </div>
          <div className="ab-calendar-foot">
            <small role="status">
              {(selectEnd ? '选择结束日期' : '选择开始日期') +
                ' · ' +
                start.slice(5) +
                ' 至 ' +
                end.slice(5)}
            </small>
            <button
              type="button"
              className="ab-btn primary sm"
              onClick={() => {
                onChange(start, end)
                close()
              }}
            >
              应用
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
