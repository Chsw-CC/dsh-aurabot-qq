import type { ReactNode } from 'react'
import { navIcon } from '../../core/ui/icons.ts'
import React, { useEffect, useRef, useState } from '../../core/ui/react.ts'

const PAGE_SIZE = 30

function pageNumbers(page: number, total: number) {
  if (total <= 6) return Array.from({ length: total }, (_, i) => i + 1)
  if (page <= 3) return [1, 2, 3, 4, null, total]
  if (page >= total - 2) return [1, null, total - 3, total - 2, total - 1, total]
  return [1, null, page - 1, page, page + 1, null, total]
}

interface GridProps<T> {
  items: T[]
  card: (item: T) => ReactNode
}

export function PluginGrid<T>({ items, card }: GridProps<T>) {
  const [selected, setSelected] = useState(1)
  const top = useRef(null)
  const total = Math.ceil(items.length / PAGE_SIZE)
  const page = Math.min(selected, total)
  const start = (page - 1) * PAGE_SIZE
  useEffect(() => {
    if (selected > total) setSelected(total)
  }, [selected, total])

  function changePage(next: number) {
    if (next < 1 || next > total || next === page) return
    setSelected(next)
    top.current?.focus({ preventScroll: true })
    top.current?.scrollIntoView({ block: 'nearest' })
  }

  const pager = (above: boolean) => (
    <nav
      className="ab-market-pager"
      aria-label={above ? '插件列表上方分页' : '插件列表下方分页'}
      ref={above ? top : undefined}
      tabIndex={-1}
    >
      <button type="button" aria-label="上一页" disabled={page === 1} onClick={() => changePage(page - 1)}>
        {navIcon('M15 5l-7 7 7 7')}
      </button>
      {pageNumbers(page, total).map((n, i) => n === null ? (
        <span key={'gap-' + i} aria-hidden="true">…</span>
      ) : (
        <button
          key={n}
          type="button"
          aria-label={'第 ' + n + ' 页'}
          aria-current={page === n ? 'page' : undefined}
          onClick={() => changePage(n)}
        >
          {n}
        </button>
      ))}
      <button type="button" aria-label="下一页" disabled={page === total} onClick={() => changePage(page + 1)}>
        {navIcon('M9 5l7 7-7 7')}
      </button>
    </nav>
  )

  return (
    <>
      {pager(true)}
      <div className="ab-grid ab-market-grid">{items.slice(start, start + PAGE_SIZE).map(card)}</div>
      {pager(false)}
    </>
  )
}
