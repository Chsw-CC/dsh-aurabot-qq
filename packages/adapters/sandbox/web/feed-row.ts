// 沙盒在独立的本机页面中使用原生 DOM 渲染消息和用户操作。
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function feedRow<T>(
  h: (tag: string, attrs: Record<string, string>, ...children: (T | string)[]) => T,
  row: { time: number; sender: string; userId: string; outgoing: boolean; account?: string; room?: string },
  content: T | string,
  actions?: T,
) {
  return h('article', { className: row.outgoing ? 'out' : '' },
    h('header', {},
      h('time', {}, clock.format(row.time)),
      ...(row.account ? [h('span', {}, row.account)] : []),
      ...(row.room ? [h('span', {}, row.room)] : []),
      h('strong', { title: row.userId }, row.sender),
      ...(actions ? [actions] : [])),
    h('div', { dir: 'auto', className: 'bubble' }, content))
}
