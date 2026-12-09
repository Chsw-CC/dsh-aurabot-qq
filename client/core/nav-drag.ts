import { useEffect, useRef, useState } from './ui/react.ts'
import {
  appendToBottom,
  moveEntry,
  NAV_ORDER_EVENT,
  ordered,
  readOrder,
  resetOrder,
  writeOrder,
} from './nav-order.ts'

export function useNavOrdering(root, defaults) {
  const [order, setOrder] = useState(readOrder)
  const [drag, setDrag] = useState(null)
  const [announcement, announce] = useState('')
  const pending = useRef(null),
    gesture = useRef(null),
    blockClick = useRef(false)
  const cancelTimer = () => {
    clearTimeout(pending.current?.timer)
    pending.current = null
  }
  const commit = (next) => {
    setOrder(next)
    writeOrder(next)
  }
  const reset = (scope?: string) => {
    commit(resetOrder(order, scope))
    announce('已恢复默认顺序')
  }
  const moveToBottom = (scope: string, id: string) => {
    const list = defaults[scope] || []
    commit(appendToBottom(order, scope, id, list))
  }

  useEffect(() => {
    const syncOrder = () => setOrder(readOrder())
    window.addEventListener(NAV_ORDER_EVENT, syncOrder)
    return () => window.removeEventListener(NAV_ORDER_EVENT, syncOrder)
  }, [])

  useEffect(() => {
    let frame = 0
    const update = (g) => {
      const nav = root.current,
        bounds = nav.getBoundingClientRect()
      const scale = bounds.height / nav.offsetHeight
      const top = (g.y - bounds.top) / scale - g.offset
      g.ghost.style.top = Math.max(0, Math.min(nav.clientHeight - g.ghost.offsetHeight, top)) + 'px'
      const hit = document.elementFromPoint(g.x, g.y)
      const row = hit?.closest(
        g.scope === 'groups' ? '[data-order-scope="groups"]' : '[data-order-key]',
      ) as HTMLElement
      const over =
        nav.contains(row) && row.dataset.orderScope === g.scope ? row.dataset.orderId : null
      if (over === g.over) return
      g.over = over
      const after = g.ids.indexOf(over) > g.ids.indexOf(g.id)
      setDrag({ scope: g.scope, id: g.id, over, valid: !!over, edge: after ? 'after' : 'before' })
    }
    const scroll = () => {
      frame = 0
      const g = gesture.current
      if (!g) return
      const box = g.area.getBoundingClientRect()
      if (g.x < box.left || g.x > box.right || g.y < box.top || g.y > box.bottom) return
      const distance = g.y - box.top < 36 ? g.y - box.top - 36 : Math.max(0, g.y - box.bottom + 36)
      if (!distance) return
      const prev = g.area.scrollTop
      g.area.scrollTop += Math.sign(distance) * Math.ceil(Math.abs(distance) / 4)
      if (prev !== g.area.scrollTop) {
        update(g)
        frame = requestAnimationFrame(scroll)
      }
    }
    const move = (e) => {
      const wait = pending.current
      if (wait?.pointer === e.pointerId && Math.hypot(e.clientX - wait.x, e.clientY - wait.y) > 4) {
        if (wait.triggerOnMove) wait.startFn()
        else cancelTimer()
      }
      const g = gesture.current
      if (!g || g.pointer !== e.pointerId) return
      e.preventDefault()
      g.x = e.clientX
      g.y = e.clientY
      update(g)
      if (!frame) frame = requestAnimationFrame(scroll)
    }
    const end = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.pointerId != null && (gesture.current || pending.current)?.pointer !== e.pointerId)
        return
      cancelTimer()
      const g = gesture.current
      if (!g) return
      if (e.type === 'pointerup') {
        g.x = e.clientX
        g.y = e.clientY
        update(g)
      }
      gesture.current = null
      cancelAnimationFrame(frame)
      frame = 0
      g.ghost.remove()
      setDrag(null)
      if (e.type !== 'pointerup' || !g.over || g.over === g.id) return
      commit(moveEntry(g.base, g.scope, g.id, g.scope, g.over, g.ids))
      announce('已移到第 ' + (g.ids.indexOf(g.over) + 1) + ' 位')
    }
    document.addEventListener('pointermove', move, { passive: false })
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    document.addEventListener('keydown', end)
    window.addEventListener('blur', end)
    return () => {
      cancelTimer()
      cancelAnimationFrame(frame)
      gesture.current?.ghost.remove()
      gesture.current = null
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      document.removeEventListener('keydown', end)
      window.removeEventListener('blur', end)
    }
  }, [])

  const bindings = (scope, id) => ({
    'data-order-key': JSON.stringify([scope, id]),
    'data-order-id': id,
    'data-order-scope': scope,
    onPointerDown: (e) => {
      if (e.button !== 0 || !e.isPrimary || gesture.current) return
      blockClick.current = false
      if (e.target.closest('[data-nosort]')) return
      e.stopPropagation()
      cancelTimer()
      const el = e.currentTarget,
        x = e.clientX,
        y = e.clientY,
        pointer = e.pointerId,
        touch = e.pointerType === 'touch'
      const start = () => {
        cancelTimer()
        const nav = root.current
        if (!nav?.contains(el)) return
        const button = el.querySelector('button'),
          rect = button.getBoundingClientRect(),
          box = nav.getBoundingClientRect()
        const scaleX = box.width / nav.offsetWidth,
          scaleY = box.height / nav.offsetHeight
        const ghost = document.createElement('div')
        ghost.className = 'v2-drag-ghost'
        ghost.textContent = button.querySelector('.v2-label')?.textContent || button.textContent
        ghost.setAttribute('aria-hidden', 'true')
        Object.assign(ghost.style, {
          width: rect.width / scaleX + 'px',
          left: (rect.left - box.left) / scaleX + 'px',
          top: (rect.top - box.top) / scaleY + 'px',
        })
        nav.append(ghost)
        blockClick.current = true
        if (touch) navigator.vibrate?.(10)
        gesture.current = {
          scope,
          id,
          x,
          y,
          pointer,
          ghost,
          area: nav.querySelector('.v2-nav-scroll'),
          offset: (y - rect.top) / scaleY,
          over: id,
          ids: ordered(order, scope, defaults[scope]),
          base: order,
        }
        setDrag({ scope, id, over: id, valid: true })
      }
      if (e.target.closest('.v2-grip')) {
        e.preventDefault()
        start()
      } else if (e.target.closest('.v2-archive-grip')) {
        pending.current = {
          x,
          y,
          pointer,
          triggerOnMove: true,
          startFn: start,
          timer: setTimeout(start, touch ? 360 : 260),
        }
      } else pending.current = { x, y, pointer, timer: setTimeout(start, touch ? 400 : 250) }
    },
    onClickCapture: (e) => {
      if (blockClick.current) {
        blockClick.current = false
        e.preventDefault()
        e.stopPropagation()
      }
    },
    onKeyDown: (e) => {
      if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      const ids = ordered(order, scope, defaults[scope]),
        i = ids.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1)
      if (ids[i]) {
        commit(moveEntry(order, scope, id, scope, ids[i], ids))
        announce('已移到第 ' + (i + 1) + ' 位')
      }
    },
    'data-lifted': (drag?.scope === scope && drag.id === id) || undefined,
    'data-insert':
      drag?.scope === scope && drag.over === id && drag.id !== id ? drag.edge : undefined,
  })
  return { order, drag, bindings, reset, moveToBottom, announcement }
}
