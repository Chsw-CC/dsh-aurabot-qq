import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { Card, h } from '../../core/ui/ui.ts'
import { post } from '../../core/api/api.ts'
import { bindingKey, type PersonaTarget } from '../../../src/persona/bindings.ts'

const kinds = { group: '群聊', private: '私聊', channel: '频道' }
const targetLabel = scope => [scope.platform, scope.botId, scope.type && kinds[scope.type] + ' ' + scope.id].filter(Boolean).join(' / ')

export function PersonaBindings({ st, toast, reload }) {
  const cards = st.personas || []
  const config = st.config.persona
  const bindings = config.bindings || []
  const [selected, select] = useState(config.current || cards[0]?.id || '')
  const [platform, setPlatform] = useState('')
  const [botId, setBot] = useState('')
  const [type, setType] = useState('')
  const [channel, setChannel] = useState('')
  const [busy, setBusy] = useState(false)
  const drawing = useRef(null)
  const [paths, setPaths] = useState([])
  const targets = new Map<string, PersonaTarget>()
  for (const row of st.connections || []) {
    if (!row.platform) continue
    const platformScope = { platform: row.platform }
    targets.set(bindingKey(platformScope), platformScope)
    if (row.id) {
      const botScope = { platform: row.platform, botId: row.id }
      targets.set(bindingKey(botScope), botScope)
    }
  }
  for (const row of bindings) targets.set(bindingKey(row), row)
  const links = new Map<string, string>(bindings.map(row => [bindingKey(row), row.persona]))
  links.set('default', config.current)
  const layout = JSON.stringify([cards.map(p => [p.id, p.name]), [...targets.keys()], [...links]])
  useEffect(() => {
    const el = drawing.current
    if (!el) return
    const measure = () => {
      const origin = el.getBoundingClientRect()
      const sources = new Map<string, DOMRect>()
      for (const card of el.querySelectorAll('[data-persona]')) sources.set(card.dataset.persona, card.getBoundingClientRect())
      const curves = []
      for (const node of el.querySelectorAll('[data-target]')) {
        const source = sources.get(links.get(node.dataset.target))
        if (!source) continue
        const dest = node.getBoundingClientRect()
        const x = source.right - origin.left, y = source.top + source.height / 2 - origin.top
        const end = dest.left - origin.left, bottom = dest.top + dest.height / 2 - origin.top
        const mid = (x + end) / 2
        curves.push({ key: node.dataset.target, d: 'M' + x + ',' + y + ' C' + mid + ',' + y + ' ' + mid + ',' + bottom + ' ' + end + ',' + bottom })
      }
      setPaths(curves)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const node of el.querySelectorAll('button[data-target],button[data-persona]')) observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [layout])
  const bind = async (scope, persona) => {
    if (busy || (!scope && !persona)) return
    setBusy(true)
    try {
      const result = scope ? await post('/persona/bind', { ...scope, persona }) : await post('/persona/use', { id: persona })
      if (!result.ok) return toast(result.message || '保存绑定失败', 'err')
      await reload()
      toast(persona ? '人格绑定已保存' : '已解除绑定', 'ok')
    } finally { setBusy(false) }
  }
  const node = (key, scope, label) => {
    const id = links.get(key)
    return h('div', { key, className: 'ab-bind-destination' },
      h('button', { type: 'button', 'data-target': key, className: 'ab-bind-node', disabled: busy || !selected,
        onClick: () => bind(scope, selected), onDragOver: e => e.preventDefault(), onDrop: e => {
          e.preventDefault()
          const source = e.dataTransfer.getData('application/x-aurabot-persona')
          if (cards.some(card => card.id === source)) bind(scope, source)
        } }, h('b', null, label), h('small', null, cards.find(card => card.id === id)?.name || '继承上级人格')),
      id && scope ? h('button', { type: 'button', className: 'ab-unlink', disabled: busy, 'aria-label': '解除绑定 ' + label, onClick: () => bind(scope, null) }, '×') : null)
  }
  const fieldsReady = platform.trim() && (!type || channel.trim())
  const scope = { platform: platform.trim(), ...(botId.trim() && { botId: botId.trim() }), ...(type && { type, id: channel.trim() }) }
  const platforms = [...new Set([...targets.values()].map(row => row.platform))]
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '角色卡与使用范围', desc: '先点左侧角色卡，再点右侧目标，也可以拖动连线。频道优先于机器人和平台，其他会话使用默认人格。' },
      h('div', { className: 'ab-bind-canvas', ref: drawing },
        h('svg', { 'aria-hidden': true, className: 'ab-bind-lines' }, paths.map(path => h('path', { key: path.key, d: path.d }))),
        h('div', { className: 'ab-bind-col' }, cards.map(card => h('button', { key: card.id, type: 'button', className: 'ab-bind-node',
          'data-persona': card.id, 'aria-pressed': card.id === selected, draggable: true,
          onClick: () => select(card.id), onDragStart: e => { select(card.id); e.dataTransfer.setData('application/x-aurabot-persona', card.id) } },
          h('b', null, card.name), h('small', null, (card.tags || []).join(' · ') || card.id)))),
        h('div', { className: 'ab-bind-col' }, node('default', null, '默认人格'), [...targets].map(([key, scope]) => node(key, scope, targetLabel(scope)))))),
    h(Card, { title: '绑定到指定会话' },
      h('form', { className: 'ab-binding-form', onSubmit: e => { e.preventDefault(); if (fieldsReady && selected) bind(scope, selected) } },
        h('label', null, '平台', h('input', { className: 'ab-input', list: 'ab-bind-platforms', required: true, value: platform, onChange: e => {setPlatform(e.target.value); setBot('')} })),
        h('datalist', { id: 'ab-bind-platforms' }, platforms.map(p => h('option', { key: p, value: p }))),
        h('label', null, '机器人 ID（选填）', h('input', { className: 'ab-input', list: 'ab-bind-bots', value: botId, onChange: e => setBot(e.target.value) })),
        h('datalist', { id: 'ab-bind-bots' }, (st.connections || []).filter(row => row.platform === platform && row.id).map(row => h('option', { key: row.id, value: row.id }))),
        h('label', null, '范围', h('select', { className: 'ab-input', value: type, onChange: e => setType(e.target.value) },
          h('option', { value: '' }, '全部会话'), ...Object.entries(kinds).map(([k,v]) => h('option', { key: k, value: k }, v)))),
        type && h('label', null, kinds[type] + ' ID', h('input', { required: true, className: 'ab-input', value: channel, onChange: e => setChannel(e.target.value) })),
        h('button', { type: 'submit', className: 'ab-btn primary', disabled: busy || !fieldsReady || !selected }, '绑定所选角色卡'))))
}
