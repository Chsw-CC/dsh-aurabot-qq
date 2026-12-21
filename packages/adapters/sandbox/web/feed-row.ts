// 主面板用 React 渲染，隔离在本机端口的沙盒用原生 DOM 渲染同一行。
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
