import { type InboundAccess, type InboundRule, defaultInboundAccess } from '../../../src/chat/inbound/filter/global-access.ts'
import { useState } from '../../core/ui/react.ts'
import { Btn, Card, Switch, h } from '../../core/ui/ui.ts'

type ListKey = 'groups' | 'privateUsers' | 'blockedUsers'
interface Account { platform: string; id: string; nickname?: string }
const lists: { key: ListKey; title: string; toggle?: 'limitGroups' | 'limitPrivate'; target: string }[] = [
  { key: 'groups', title: '群与频道白名单', toggle: 'limitGroups', target: '群或频道 ID' },
  { key: 'privateUsers', title: '私聊白名单', toggle: 'limitPrivate', target: '私聊用户 ID' },
  { key: 'blockedUsers', title: '用户黑名单', target: '用户 ID' },
]

function RuleList({ rules, setRules, accounts, platforms, target }) {
  const [platform, setPlatform] = useState('*')
  const [botId, setBotId] = useState('')
  const [id, setId] = useState('')
  const value = id.trim()
  const duplicate = rules.some(rule => rule.platform === platform && (rule.botId || '') === botId && rule.id === value)
  const add = value && value.length <= 256 && !/[\p{Cc}]/u.test(value) && !duplicate
  return h('div', { className: 'ab-grid' },
    h('form', { className: 'ab-binding-form', onSubmit: event => {
      event.preventDefault()
      if (!add) return
      setRules([...rules, { platform, ...(botId && { botId }), id: value }])
      setId('')
    } },
      h('label', null, '平台', h('select', { className: 'ab-input', value: platform, onChange: e => { setPlatform(e.target.value); setBotId('') } },
        h('option', { value: '*' }, '所有平台'), platforms.map(p => h('option', { key: p, value: p }, p)))),
      h('label', null, '机器人', h('select', { className: 'ab-input', value: botId, disabled: platform === '*', onChange: e => setBotId(e.target.value) },
        h('option', { value: '' }, '所有账号'), accounts.filter(a => a.platform === platform).map(a => h('option', { key: a.id, value: a.id }, a.nickname ? a.nickname + ' · ' + a.id : a.id)))),
      h('label', null, target, h('input', { className: 'ab-input', value: id, maxLength: 256, required: true, onChange: e => setId(e.target.value) })),
      h('button', { type: 'submit', className: 'ab-btn', disabled: !add }, '添加')),
    rules.map((rule: InboundRule, i: number) => h('div', { key: JSON.stringify(rule), className: 'ab-list-row' },
      h('div', { className: 'ab-list-main' }, h('b', null, rule.id), h('small', null, [rule.platform === '*' ? '所有平台' : rule.platform, rule.botId || '所有账号'].join(' · '))),
      h(Btn, { small: true, onClick: () => setRules(rules.filter((_, n) => n !== i)) }, '移除'))))
}

export function InboundAccessPage({ st, draft, setDraft }) {
  const settings: InboundAccess = draft.inboundAccess || defaultInboundAccess
  const accounts: Account[] = (st.connections || []).filter(row => row.platform && row.id)
  const platforms = [...new Set(['sandbox', ...accounts.map(a => a.platform), ...lists.flatMap(list => settings[list.key].map(r => r.platform))])].filter(id => id !== '*')
  const change = (patch: Partial<InboundAccess>) => setDraft({ ...draft, inboundAccess: { ...settings, ...patch } })
  return h('div', { className: 'ab-grid' },
    h('p', { className: 'ab-muted' }, '规则在指令、中间件和聊天之前执行，也适用于主人和沙盒。黑名单优先。'),
    lists.map(({ key, title, toggle, target }) => h(Card, { key, title,
      desc: toggle ? '开启后只接收名单内的消息。名单为空时拦截此类全部消息。' : '拦截名单内用户的私聊、群聊和频道消息。',
      right: toggle && h(Switch, { on: settings[toggle], title: '启用' + title, onChange: enabled => change({ [toggle]: enabled }) }) },
      h(RuleList, { rules: settings[key], setRules: next => change({ [key]: next }), accounts, platforms, target }))))
}
