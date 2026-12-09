import React from './ui/react.ts'
import { useEffect, useRef, useState } from './ui/react.ts'

export function MoreApps({ entry, children, active, route }) {
  const row = useRef(null),
    trigger = useRef(null),
    panel = useRef(null),
    timer = useRef(null)
  const [open, setOpen] = useState(false)
  const cancelClose = () => clearTimeout(timer.current)
  const hide = () => panel.current?.hidePopover()
  const leave = (event) => {
    cancelClose()
    if (event.pointerType === 'mouse')
      timer.current = setTimeout(() => {
        if (!panel.current?.contains(document.activeElement)) hide()
      }, 180)
  }
  function show() {
    cancelClose()
    const menu = panel.current,
      anchor = row.current.getBoundingClientRect()
    menu.style.removeProperty('max-height')
    menu.showPopover()
    const gap = 4,
      edge = 8
    const width = menu.offsetWidth
    const fitsRight = anchor.right + gap + width <= window.innerWidth - edge
    const fitsLeft = anchor.left - gap - width >= edge
    let x = anchor.right + gap
    let y = anchor.top
    if (!fitsRight && fitsLeft) x = anchor.left - gap - width
    if (!fitsRight && !fitsLeft) {
      x = anchor.right - width
      const below = window.innerHeight - edge - anchor.bottom - gap
      const above = anchor.top - gap - edge
      const openBelow = below >= menu.offsetHeight || below >= above
      const available = openBelow ? below : above
      menu.style.maxHeight = Math.min(menu.offsetHeight, Math.max(0, available)) + 'px'
      y = openBelow ? anchor.bottom + gap : anchor.top - gap - menu.offsetHeight
    }
    menu.style.left = Math.max(edge, Math.min(x, window.innerWidth - width - edge)) + 'px'
    menu.style.top =
      Math.max(edge, Math.min(y, window.innerHeight - menu.offsetHeight - edge)) + 'px'
  }
  useEffect(() => {
    const menu = panel.current
    const sync = () => setOpen(menu.matches(':popover-open'))
    menu.addEventListener('toggle', sync)
    window.addEventListener('resize', hide)
    hide()
    return () => {
      cancelClose()
      menu.removeEventListener('toggle', sync)
      window.removeEventListener('resize', hide)
    }
  }, [route])
  return (
    <div
      ref={row}
      className="v2-more"
      data-active-more={active || undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && !event.buttons) show()
      }}
      onPointerLeave={leave}
      onBlur={(event) => {
        if (event.relatedTarget && !row.current.contains(event.relatedTarget)) hide()
      }}
    >
      {entry}
      <button
        className="v2-more-toggle"
        type="button"
        ref={trigger}
        title="更多应用"
        aria-label="更多应用"
        aria-expanded={open}
        aria-controls="ab-more-apps"
        popoverTarget="ab-more-apps"
        onClick={(event) => {
          event.preventDefault()
          if (panel.current.matches(':popover-open')) hide()
          else show()
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            show()
            panel.current.querySelector('button')?.focus()
          }
        }}
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="m6 3.5 4.5 4.5L6 12.5" />
        </svg>
      </button>
      <div
        ref={panel}
        id="ab-more-apps"
        popover="auto"
        className="v2-more-menu"
        aria-label="更多应用"
        onPointerEnter={cancelClose}
        onPointerLeave={leave}
        onClick={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            hide()
            trigger.current?.focus()
            e.preventDefault()
            e.stopPropagation()
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}
