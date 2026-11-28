import { useEffect, useRef, useState } from '../core/ui/react.ts'
import { get } from '../core/api/api.ts'
import { cx, h } from '../core/ui/ui.ts'

import { AccountIdentity, STATUS_DOT, STATUS_TEXT } from '../core/ui/bot-account.ts'

interface Machine { cpu: number | null; memory: number; total: number; uptime: number }
const gib = (bytes: number) => (bytes / 2 ** 30).toFixed(1) + ' GB'

export function RuntimeStatus({ rows }) {
  const panel = useRef(null)
  const [open, setOpen] = useState(false)
  const [machine, setMachine] = useState(null as Machine | null)
  useEffect(() => {
    if (!open) return
    let active = true
    const read = async () => {
      try {
        const result = await get('/panel/machine')
        if (active && result.ok) setMachine(result.machine)
      } catch { /* 下次采样重试 */ }
    }
    const dismissOutside = event => { if (!panel.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('pointerdown', dismissOutside)
    read()
    const timer = setInterval(read, 2000)
    return () => { active = false; clearInterval(timer); document.removeEventListener('pointerdown', dismissOutside) }
  }, [open])
  const online = rows.filter(row => row.instanceId !== 'sandbox' && row.stage === 'connected').length
  return h('aside', { className: 'ab-runtime', ref: panel,
    onPointerEnter: e => { if (e.pointerType === 'mouse') setOpen(true) },
    onPointerLeave: e => { if (e.pointerType === 'mouse') setOpen(false) },
    onBlur: e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) },
    onKeyDown: e => { if (e.key === 'Escape') setOpen(false) } },
    h('button', { type: 'button', 'aria-label': '机器人与机器状态', 'aria-expanded': open,
      onClick: () => setOpen(previous => !previous) }, h('i', { className: cx('ab-dot', online && 'ok') }), online + ' 个机器人在线', h('span', null, '⌃')),
    open && h('section', { className: 'ab-runtime-pop', 'aria-label': '运行状态' },
      h('strong', null, '机器人'),
      rows.length ? rows.map(row => {
        const status = row.stage === 'disabled' ? 'disabled' : row.status
        return h('div', { className: 'ab-runtime-bot', key: JSON.stringify([row.platform, row.instanceId, row.id]) },
          h(AccountIdentity, { row, rows }),
          h('span', { className: 'ab-account-status', title: row.reason || undefined },
            h('i', { className: cx('ab-dot', STATUS_DOT[status]) }), STATUS_TEXT[status] || status))
      })
        : h('small', null, '暂无已接入的机器人'),
      h('strong', null, '运行机器'),
      machine ? h('dl', null,
        h('dt', null, 'CPU'), h('dd', null, machine.cpu == null ? '采样中…' : machine.cpu + '%'),
        h('dt', null, '内存'), h('dd', null, gib(machine.memory) + ' / ' + gib(machine.total)),
        h('dt', null, '宿主已运行'), h('dd', null, Math.floor(machine.uptime / 60) + ' 分钟'))
        : h('small', null, '正在获取状态…')))
}
