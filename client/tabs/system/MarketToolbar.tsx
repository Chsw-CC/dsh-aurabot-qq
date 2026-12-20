import type { ReactNode } from 'react'
import { navIcon } from '../../core/ui/icons.ts'
import React from '../../core/ui/react.ts'

interface ToolbarProps {
  title: string
  count: number
  search: ReactNode
  sort?: ReactNode
  refresh: () => void
  loading: boolean
  disabled?: boolean
  children?: ReactNode
}

export function MarketToolbar({
  title,
  count,
  search,
  sort,
  refresh,
  loading,
  disabled,
  children,
}: ToolbarProps) {
  return (
    <div className="ab-market-toolbar">
      <div className="ab-market-intro">
        <h2>{title}</h2>
        <span>共 {count} 项</span>
      </div>
      <div className="ab-market-tools">
        <div className="ab-market-search">
          {navIcon('M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6')}
          {search}
        </div>
        {sort}
        <button
          type="button"
          className="ab-market-refresh"
          title="刷新市场"
          aria-label={loading ? '刷新中…' : '刷新市场'}
          disabled={disabled || loading}
          onClick={refresh}
        >
          {loading ? <i className="ab-spin" /> : navIcon('M20 10a8 8 0 1 0-1 7M20 4v6h-6')}
        </button>
        {children}
      </div>
    </div>
  )
}

interface FilterProps {
  labels?: Record<string, string>
  groups: string[][]
  value: string
  onChange: (value: string) => void
}

export function MarketFilters({ groups, labels, value, onChange }: FilterProps) {
  const counts = new Map<string, number>()
  for (const group of groups) {
    for (const key of new Set(group)) {
      if (key) counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  if (!counts.size) return null
  const options = [['', groups.length] as const, ...counts]
  const label = (key: string) => {
    if (!key) return '全部'
    return labels && Object.hasOwn(labels, key) ? labels[key] : key
  }
  const name = labels ? '筛选分类' : '筛选标签'
  return (
    <div className="ab-market-filters" role="group" aria-label={name}>
      {options.map(([key, count]) => (
        <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>
          {label(key)}
          <small>{count}</small>
        </button>
      ))}
      <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([key, count]) => (
          <option key={key} value={key}>
            {key ? label(key) : labels ? '全部分类' : '全部标签'} ({count})
          </option>
        ))}
      </select>
    </div>
  )
}
