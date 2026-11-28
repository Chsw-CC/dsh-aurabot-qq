import React, { useEffect, useRef, useState } from './ui/react.ts'
import { h } from './ui/ui.ts'

export function useNavMenu({ select, rename, add, toast }) {
  const [menu, setMenu] = useState(null)
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState('')
  const popup = useRef(null)
  const hold = useRef(null)
  const skipClick = useRef(false)
  const clear = () => { if (hold.current) clearTimeout(hold.current.timer); hold.current = null }
  useEffect(() => () => clear(), [])
  const close = () => { setMenu(null); setEditing(false) }
  React.useLayoutEffect(() => {
    if (!menu) return
    const node = popup.current
    node.showPopover()
    const box = node.getBoundingClientRect()
    node.style.left = Math.max(6, Math.min(innerWidth - box.width - 6, menu.x)) + 'px'
    node.style.top = Math.max(6, Math.min(innerHeight - box.height - 6, menu.y)) + 'px'
    const field = node.querySelector('input')
    if (field) { field.focus(); field.select() } else node.querySelector('button')?.focus()
    const outside = e => { if (e.button !== 2 && !node.contains(e.target)) close() }
    const escape = e => { if (e.key === 'Escape') { e.preventDefault(); close(); menu.anchor.focus() } }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true) }
  }, [menu, editing])

  const events = (tab, plugin, rail = false) => {
    if (!rail && !plugin) return {}
    const show = (anchor, x, y) => { setEditing(false); setMenu({ tab, plugin, rail, x, y, anchor }) }
    return {
      onContextMenu: e => {
        clear()
        if (menu && !skipClick.current) { close(); return }
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        show(e.currentTarget, e.clientX || rect.left, e.clientY || rect.bottom)
      },
      onPointerDown: e => {
        clear(); skipClick.current = false
        if (e.pointerType !== 'touch' || !e.isPrimary) return
        const { currentTarget: anchor, clientX: x, clientY: y } = e
        hold.current = { x, y, timer: setTimeout(() => { skipClick.current = true; show(anchor, x, y) }, 500) }
      },
      onPointerMove: e => { if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 9) clear() },
      onPointerUp: clear, onPointerCancel: clear, onPointerLeave: clear,
      onClickCapture: e => { if (skipClick.current) { skipClick.current = false; e.preventDefault(); e.stopPropagation() } },
    }
  }
  function action(text, run) {
    return h('button', { key: text, type: 'button', role: 'menuitem', onClick: () => { close(); run() } }, text)
  }
  const content = menu && h('div', { ref: popup, popover: 'manual', className: 'ab-nav-menu', role: editing ? 'dialog' : 'menu',
    'aria-label': editing ? '重命名插件' : '页面操作', onContextMenu: () => close() },
    editing ? h('form', { onSubmit: e => { e.preventDefault(); rename(menu.plugin.id, label.trim() || null); close(); menu.anchor.focus() } },
      h('label', null, '侧栏显示名称', h('input', { className: 'ab-input', maxLength: 64, value: label, placeholder: menu.plugin.name, onChange: e => setLabel(e.target.value) })),
      h('button', { type: 'submit', className: 'ab-btn primary' }, '保存名称')) :
    menu.rail ? [
      action('在新标签页中打开', () => {
        const url = new URL(menu.tab.page?.url || location.href, location.href)
        if (!menu.tab.page) url.searchParams.set('aurabotTab', menu.tab.id)
        if (['http:', 'https:'].includes(url.protocol)) window.open(url.href, '_blank', 'noopener,noreferrer')
      }),
      action(menu.plugin ? '跳转到插件配置项' : '打开全局设置', () => select({ id: menu.plugin?.tab || 'global' })),
    ] : [
      h('button', { key: 'rename', type: 'button', role: 'menuitem', onClick: () => { setLabel(menu.tab.navLabel || menu.plugin.name); setEditing(true) } }, '重命名插件'),
      action('添加配置', () => { if (menu.plugin.reusable) { select({ id: menu.plugin.tab }); add(menu.plugin) } else toast('该插件不可复用') }),
    ])
  return { events, content }
}
