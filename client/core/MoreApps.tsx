import React from './ui/react.ts'
import { useEffect, useRef, useState } from './ui/react.ts'

export function MoreApps({ children, active, route }) {
  const trigger = useRef(null),
    panel = useRef(null),
    timer = useRef(null)
  const [open, setOpen] = useState(false)
  const cancelClose = () => clearTimeout(timer.current)
  const hide = () => panel.current?.hidePopover()
  const leave = (event) => {
    if (event.pointerType === 'mouse')
      timer.current = setTimeout(() => {
        if (!panel.current?.contains(document.activeElement)) hide()
      }, 180)
  }
  function show() {
    cancelClose()
    const menu = panel.current,
      anchor = trigger.current.getBoundingClientRect()
    menu.showPopover()
    const x =
      anchor.right + menu.offsetWidth + 4 <= window.innerWidth
        ? anchor.right + 4
        : window.innerWidth - menu.offsetWidth - 8
    menu.style.left = Math.max(8, x) + 'px'
    menu.style.top = Math.max(8, Math.min(anchor.top, window.innerHeight - menu.offsetHeight - 8)) + 'px'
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
    <div className="v2-item v2-more">
      <button
        type="button"
        ref={trigger}
        title="更多应用"
        aria-expanded={open}
        aria-controls="ab-more-apps"
        data-active-more={active || undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') show()
        }}
        onPointerLeave={leave}
        onClick={(e) => {
          if (open && (e.nativeEvent as PointerEvent).pointerType !== 'mouse') hide()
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
        <span className="v2-symbol" aria-hidden>
          ⋯
        </span>
        <span className="v2-label">更多</span>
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
