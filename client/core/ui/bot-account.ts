import { h } from './ui.ts'

export const STATUS_TEXT: Record<string, string> = { online: '在线', offline: '离线', connecting: '连接中', registered: '已注册', error: '连接出错', waiting: '等待连接', disabled: '已停用' }
export const STATUS_DOT: Record<string, string> = { online: 'ok', connecting: 'warn', waiting: 'warn', error: 'err' }

export function AccountIdentity({ row }) {
  const name = row.nickname || row.selfId || row.instanceId || row.platform
  return h('span', { className: 'ab-account-identity' },
    h('span', { className: 'ab-account-avatar', 'aria-hidden': true }, Array.from(String(name))[0],
      row.avatar && h('img', { key: row.avatar, src: row.avatar, alt: '', referrerPolicy: 'no-referrer', onError: e => { e.currentTarget.hidden = true } })),
    h('span', { className: 'ab-account-name' }, h('b', null, name),
      h('small', null, [row.platform, row.selfId || row.instanceId].filter(Boolean).join(' · '))))
}
