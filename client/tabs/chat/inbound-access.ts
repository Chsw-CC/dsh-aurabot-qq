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

function RuleList({ rules, setRules, accounts, platform, target }) {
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
      h('label', null, '机器人', h('select', { className: 'ab-input', value: botId, disabled: platform === '*', onChange: e => setBotId(e.target.value) },
        h('option', { value: '' }, '所有账号'), accounts.filter(a => a.platform === platform).map(a => h('option', { key: a.id, value: a.id }, a.nickname ? a.nickname + ' · ' + a.id : a.id)))),
      h('label', null, target, h('input', { className: 'ab-input', value: id, maxLength: 256, required: true, onChange: e => setId(e.target.value) })),
      h('button', { type: 'submit', className: 'ab-btn', disabled: !add }, '添加')),
    rules.map((rule: InboundRule, i: number) => rule.platform === platform && h('div', { key: JSON.stringify(rule), className: 'ab-list-row' },
      h('div', { className: 'ab-list-main' }, h('b', null, rule.id), h('small', null, [rule.platform === '*' ? '所有平台' : rule.platform, rule.botId || '所有账号'].join(' · '))),
      h(Btn, { small: true, onClick: () => setRules(rules.filter((_, n) => n !== i)) }, '移除'))))
}

export function InboundAccessPage({ st, draft, setDraft, blacklist }) {
  const settings: InboundAccess = draft.inboundAccess || defaultInboundAccess
  const accounts: Account[] = (st.connections || []).filter(row => row.platform && row.id)
  const [platform, setPlatform] = useState('*')
  const declared = (st.modules || []).filter(m => m.kind === 'adapter').flatMap(m => m.platforms || [])
  const limits = settings.platformLimits || []
  const platforms = [...new Set(['sandbox', ...declared, ...accounts.map(a => a.platform), ...limits.map(r => r.platform),
    ...lists.flatMap(list => settings[list.key].map(r => r.platform))])].filter(id => id && id !== '*')
  const local = limits.find(row => row.platform === platform)
  const change = (patch: Partial<InboundAccess>) => setDraft({ ...draft, inboundAccess: { ...settings, ...patch } })
  const setLimit = (toggle: 'limitGroups' | 'limitPrivate', enabled: boolean) => {
    if (platform === '*') return change({ [toggle]: enabled })
    const rule = { limitGroups: false, limitPrivate: false, ...local, platform, [toggle]: enabled }
    const others = limits.filter(row => row.platform !== platform)
    change({ platformLimits: rule.limitGroups || rule.limitPrivate ? [...others, rule] : others })
  }
  return h('div', { className: 'ab-grid' },
    h(Card, { title: blacklist ? '平台黑名单' : '平台白名单', desc: '规则在指令、中间件和聊天之前执行，也适用于主人和沙盒。黑名单优先。' },
      h('label', { className: 'ab-flex' }, '配置范围', h('select', { className: 'ab-input', value: platform, onChange: e => setPlatform(e.target.value) },
        h('option', { value: '*' }, '所有平台'), platforms.map(p => h('option', { key: p, value: p }, p === 'sandbox' ? '沙盒' : p))))),
    lists.filter(list => blacklist === (list.key === 'blockedUsers')).map(({ key, title, toggle, target }) => {
      const inherited = Boolean(toggle && platform !== '*' && settings[toggle])
      return h(Card, { key, title,
        desc: toggle ? inherited ? '所有平台已启用此限制。这里可添加本平台允许接收的目标。' : '开启后仅接收名单内的消息。名单为空时拦截所选范围内的此类消息。'
          : '拦截名单内用户的私聊、群聊和频道消息。',
        right: toggle && h(Switch, { on: settings[toggle] || local?.[toggle], disabled: inherited, title: '启用' + title, onChange: enabled => setLimit(toggle, enabled) }) },
        h(RuleList, { key: platform, rules: settings[key], setRules: next => change({ [key]: next }), accounts, platform, target }))
    }))
}
