import React, { useEffect, useRef, useState } from '../core/ui/react.ts'
import { get } from '../core/api/api.ts'
import { cx } from '../core/ui/ui.ts'

import { AccountIdentity, STATUS_DOT, STATUS_TEXT } from '../core/ui/bot-account.ts'

interface Machine {
  cpu: number | null
  memory: number
  total: number
  uptime: number
}
const gib = (bytes: number) => (bytes / 2 ** 30).toFixed(1) + ' GB'

export function RuntimeStatus({ rows }) {
  const panel = useRef(null)
  const pop = useRef(null)
  const [open, setOpen] = useState(false)
  const [machine, setMachine] = useState(null as Machine | null)
  useEffect(() => {
    if (!open) return
    let active = true
    let lastSnap = ''
    const read = async () => {
      if (document.hidden) return
      try {
        const result = await get('/panel/machine')
        if (active && result.ok) {
          const snap = JSON.stringify(result.machine)
          if (snap !== lastSnap) {
            lastSnap = snap
            setMachine(result.machine)
          }
        }
      } catch {}
    }
    const dismissOutside = (event) => {
      if (!panel.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    read()
    const timer = setInterval(read, 2000)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('pointerdown', dismissOutside)
    }
  }, [open])
  React.useLayoutEffect(() => {
    if (!open || !pop.current) return
    const bubble = pop.current
    bubble.showPopover()
    const position = () => {
      const anchor = panel.current.getBoundingClientRect()
      const box = bubble.getBoundingClientRect()
      bubble.style.left = Math.max(6, Math.min(anchor.right, innerWidth - box.width - 6)) + 'px'
      bubble.style.top =
        Math.max(6, Math.min(anchor.bottom - box.height, innerHeight - box.height - 6)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(bubble)
    window.addEventListener('resize', position)
    position()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      bubble.hidePopover()
    }
  }, [open])
  const online = rows.filter((row) => row.stage === 'connected').length
  return (
    <aside
      className="ab-runtime"
      ref={panel}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setOpen(true)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setOpen(false)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      <button
        type="button"
        title={online + ' 个机器人在线'}
        aria-label={online + ' 个机器人在线，查看运行状态'}
        aria-expanded={open}
        onClick={(event) =>
          setOpen((previous) =>
            event.detail && (event.nativeEvent as PointerEvent).pointerType === 'mouse'
              ? true
              : !previous,
          )
        }
      >
        {rows
          .filter((row) => row.stage === 'connected')
          .slice(0, 3)
          .map((row) => (
            <span className="v2-avatar" key={row.instanceId + '-' + row.id} aria-hidden>
              {row.avatar ? (
                <img src={row.avatar} alt="" />
              ) : (
                Array.from(String(row.nickname || row.id || '机'))[0]
              )}
            </span>
          ))}
        <i className={cx('ab-dot', online && 'ok')} />
        <b>{online}</b>
        <span>在线</span>
      </button>
      {open && (
        <section className="ab-runtime-pop" ref={pop} popover="manual" aria-label="运行状态">
          <strong>机器人</strong>
          {rows.length ? (
            rows.map((row) => {
              const status = row.status
              return (
                <div
                  className="ab-runtime-bot"
                  key={JSON.stringify([row.platform, row.instanceId, row.id])}
                >
                  <AccountIdentity row={row} rows={rows} />
                  <span className="ab-account-status" title={row.reason || undefined}>
                    <i className={cx('ab-dot', STATUS_DOT[status])} />
                    {STATUS_TEXT[status] || status}
                  </span>
                </div>
              )
            })
          ) : (
            <small>暂无已接入的机器人</small>
          )}
          <strong>运行机器</strong>
          {machine ? (
            <dl>
              <dt>CPU</dt>
              <dd>{machine.cpu == null ? '采样中…' : machine.cpu + '%'}</dd>
              <dt>内存</dt>
              <dd>{gib(machine.memory) + ' / ' + gib(machine.total)}</dd>
              <dt>宿主已运行</dt>
              <dd>{Math.floor(machine.uptime / 60) + ' 分钟'}</dd>
            </dl>
          ) : (
            <small>正在获取状态…</small>
          )}
        </section>
      )}
    </aside>
  )
}
