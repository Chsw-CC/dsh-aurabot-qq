import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { accountName } from '../../core/ui/bot-account.ts'
import { Card, h } from '../../core/ui/ui.ts'
import { get, post } from '../../core/api/api.ts'
import { bindingKey } from '../../../src/persona/bindings.ts'

const kinds = { group: '群聊', private: '私聊', channel: '频道', user: '用户' }
const targetLabel = scope => [scope.platform, scope.botId, scope.type && kinds[scope.type] + ' ' + scope.id].filter(Boolean).join(' / ')

export function PersonaBindings({ st, toast, reload }) {
  const editor = useRef(null)
  useEffect(() => {
    if (window.matchMedia('(max-width: 760px)').matches) editor.current?.focus()
  }, [])
  const cards = st.personas || []
  const config = st.config.persona
  const bindings = config.bindings || []
  const [selected, select] = useState(config.current || cards[0]?.id || '')
  const [platform, setPlatform] = useState('')
  const [botId, setBot] = useState('')
  const [type, setType] = useState('')
  const [channel, setChannel] = useState('')
  const [busy, setBusy] = useState(false)
  const [channels, setChannels] = useState([])
  const connections = st.connections || []
  const platforms = [...new Set<string>([...connections, ...bindings].map(row => row.platform).filter(Boolean))]
  const chosenPlatform = platform || platforms[0] || ''
  const bots = connections.filter(row => row.platform === chosenPlatform && row.id)
  const identityKey = JSON.stringify(bots.map(row => [row.id, row.status]))
  useEffect(() => {
    let active = true
    setChannels([])
    if (chosenPlatform) get('/persona/targets?platform=' + encodeURIComponent(chosenPlatform) + '&botId=' + encodeURIComponent(botId)).then(r => { if (active) setChannels(r.rows || []) })
    return () => { active = false }
  }, [chosenPlatform, botId, identityKey])
  const bind = async (scope, persona) => {
    if (busy) return
    setBusy(true)
    try {
      const result = await post('/persona/bind', { ...scope, persona })
      if (!result.ok) return toast(result.message || '保存绑定失败', 'err')
      await reload()
      toast(persona ? '人格绑定已保存' : '已解除绑定', 'ok')
    } catch (error) { toast(error.message || '保存绑定失败', 'err') }
    finally { setBusy(false) }
  }
  const scope = { platform: chosenPlatform, ...(botId && { botId }), ...(type && { type, id: channel.trim() }) }
  const targetKind = type === 'user' ? 'private' : type
  const fieldsReady = chosenPlatform && (!type || channel.trim())
  const options = cards.map(card => h('option', { key: card.id, value: card.id }, card.name))
  return h('section', { ref: editor, tabIndex: -1, 'aria-label': '配置单个会话的人格卡', className: 'ab-grid' },
    h(Card, { title: '配置单个会话的人格卡', desc: '已绑定的群聊、频道和私聊优先使用自己的角色卡。其他会话依次使用发言用户、机器人、平台和默认人格。' },
      h('form', { className: 'ab-binding-form', onSubmit: e => { e.preventDefault(); if (fieldsReady && selected) bind(scope, selected) } },
        h('label', null, '平台', h('select', { 'aria-label': '平台', className: 'ab-input', value: chosenPlatform, onChange: e => { setPlatform(e.target.value); setBot(''); setChannel('') } }, platforms.length ? platforms.map(p => h('option', { key: p, value: p }, p)) : h('option', { value: '' }, '请先接入机器人'))),
        h('label', null, '机器人', h('select', { 'aria-label': '机器人', className: 'ab-input', value: botId, onChange: e => { setBot(e.target.value); setChannel('') } }, h('option', { value: '' }, '此平台全部机器人'), bots.map(row => h('option', { key: row.id, value: row.id }, accountName(row, bots))))),
        h('label', null, '范围', h('select', { 'aria-label': '范围', className: 'ab-input', value: type, onChange: e => { setType(e.target.value); setChannel('') } },
          h('option', { value: '' }, '全部会话'), ...Object.entries(kinds).map(([k,v]) => h('option', { key: k, value: k }, v)))),
        type && h('label', null, '已知会话', h('select', { 'aria-label': '已知会话', className: 'ab-input', value: channels.some(c => c.kind === targetKind && c.id === channel) ? channel : '', onChange: e => setChannel(e.target.value) }, h('option', { value: '' }, '选择或填写 ID'), channels.filter(c => c.kind === targetKind).map(c => h('option', { key: c.id, value: c.id }, c.name || c.id)))),
        type && h('label', null, kinds[type] + ' ID', h('input', { 'aria-label': kinds[type] + ' ID', required: true, className: 'ab-input', value: channel, onChange: e => setChannel(e.target.value) })),
        h('label', null, '角色卡', h('select', { 'aria-label': '角色卡', className: 'ab-input', value: selected, onChange: e => select(e.target.value) }, options)),
        h('button', { type: 'submit', className: 'ab-btn primary', disabled: busy || !fieldsReady || !selected }, '保存绑定'))),
    bindings.length > 0 && h(Card, { title: '已绑定的范围' },
      bindings.map(row => h('div', { key: bindingKey(row), className: 'ab-list-row' },
        h('div', { className: 'ab-list-main' }, h('b', null, cards.find(card => card.id === row.persona)?.name || row.persona),
          h('small', null, targetLabel(row))), h('button', { type: 'button', className: 'ab-btn sm', disabled: busy,
          onClick: () => bind(row, null) }, '解除绑定')))))
}
