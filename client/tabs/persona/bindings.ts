import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { accountName } from '../../core/ui/bot-account.ts'
import { Card, h } from '../../core/ui/ui.ts'
import { get, post } from '../../core/api/api.ts'
import { boundPersona, bindingKey, type PersonaTarget } from '../../../src/persona/bindings.ts'

const kinds = { group: '群聊', private: '私聊', channel: '频道' }
function wire(from, to) {
  const x = from.x + 170, y = from.y + 30
  const reach = Math.max(46, Math.abs(to.x - x) * 0.48)
  return 'M' + x + ',' + y + ' C' + (x + reach) + ',' + y + ' ' + (to.x - reach) + ',' + to.y + ' ' + to.x + ',' + to.y
}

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
  const [positions, setPositions] = useState(() => {
    try { return JSON.parse(localStorage.getItem('aurabot.persona.layout') || '{}') || {} } catch { return {} }
  })
  const [preview, setPreview] = useState(null)
  const plane = useRef(null)
  const drag = useRef(null)
  const suppressClick = useRef(false)
  const [channels, setChannels] = useState([])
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
  const connections = st.connections || []
  const platforms: string[] = [...new Set<string>([...targets.values()].map(row => row.platform))]
  const chosenPlatform = platform || platforms[0] || ''
  const bots = connections.filter(row => row.platform === chosenPlatform && row.id)
  const identityKey = JSON.stringify(bots.map(row => [row.id, row.status]))
  useEffect(() => {
    let active = true
    setChannels([])
    if (chosenPlatform) get('/persona/targets?platform=' + encodeURIComponent(chosenPlatform) + '&botId=' + encodeURIComponent(botId)).then(r => { if (active) setChannels(r.rows || []) })
    return () => { active = false }
  }, [chosenPlatform, botId, identityKey])
  const point = (key, i, side) => positions[key] || { x: side ? 328 : 18, y: 18 + i * 78 }
  const sources = cards.map((card,i) => ({ key: 'p:' + card.id, card, pos: point('p:' + card.id, i, 0) }))
  const sinks = [['default', null], ...targets.entries()].map(([key, target], i) => {
    const id = target ? boundPersona(st.config, target as any) : config.current
    const scope = target as PersonaTarget | null
    const account = scope?.botId && connections.find(row => row.platform === scope.platform && row.id === scope.botId)
    const label = !scope ? '默认人格' : scope.type ? kinds[scope.type] + ' · ' + scope.id
      : scope.botId ? (account ? accountName(account, connections) : scope.botId) : '平台 · ' + scope.platform
    return { key: String(key), target, id, label, pos: point('t:' + key, i, 1) }
  })
  const pointAt = event => {
    const svg = plane.current
    const transform = svg?.getScreenCTM()
    return transform ? new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()) : null
  }
  const place = (key, pos) => ({ style: { left: pos.x, top: pos.y }, className: 'ab-workflow-node',
    onPointerDown: e => {
      if (!e.isPrimary || e.button !== 0 || e.target.closest('.ab-unlink,.ab-link-handle')) return
      const start = pointAt(e)
      if (!start) return
      suppressClick.current = false
      e.target.closest('.ab-bind-node')?.setPointerCapture(e.pointerId)
      drag.current = { key, pointer: e.pointerId, start, pos, moved: false }
    },
    onPointerMove: e => {
      const d = drag.current
      if (d?.key !== key || d.pointer !== e.pointerId) return
      const pt = pointAt(e)
      if (!pt) return
      const dx = pt.x - d.start.x, dy = pt.y - d.start.y
      if (!d.moved && Math.hypot(dx,dy) < 3) return
      e.preventDefault()
      d.moved = true
      const next = { x: Math.max(9, Math.round(d.pos.x + dx)), y: Math.max(0, Math.round(d.pos.y + dy)) }
      d.next = next
      setPositions(prev => ({ ...prev, [key]: next }))
    },
    onPointerUp: e => {
      const d = drag.current
      if (d?.pointer !== e.pointerId) return
      drag.current = null
      if (!d.moved) return
      suppressClick.current = true
      try { localStorage.setItem('aurabot.persona.layout', JSON.stringify({ ...positions, [key]: d.next })) } catch {}
    },
    onPointerCancel: () => { drag.current = null },
    onClickCapture: e => { if (suppressClick.current) { e.stopPropagation(); suppressClick.current = false } },
  })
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
  const portEvents = (card, pos) => ({
    onPointerDown: e => {
      if (busy || !e.isPrimary || e.button !== 0) return
      const to = pointAt(e)
      if (!to) return
      select(card.id)
      e.currentTarget.setPointerCapture(e.pointerId)
      setPreview({ from: pos, to, pointer: e.pointerId })
    },
    onPointerMove: e => {
      if (preview?.pointer !== e.pointerId) return
      const to = pointAt(e)
      const hover = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-inlet]')?.getAttribute('data-inlet')
      const inlet = sinks.find(s => s.key === hover)
      if (to) setPreview({ ...preview, to: inlet ? { x: inlet.pos.x, y: inlet.pos.y + 30 } : to, hover })
    },
    onPointerUp: e => {
      if (preview?.pointer !== e.pointerId) return
      const key = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-inlet]')?.getAttribute('data-inlet')
      setPreview(null)
      const sink = sinks.find(s => s.key === key)
      if (sink) bind(sink.target, card.id)
    },
    onLostPointerCapture: () => setPreview(null),
  })
  const scope = { platform: chosenPlatform, ...(botId && { botId }), ...(type && { type, id: channel.trim() }) }
  const fieldsReady = chosenPlatform && (!type || channel.trim())
  const all = [...sources, ...sinks]
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '角色卡与使用范围', desc: '拖动卡片整理画布。点选角色卡，再点一个平台、机器人或会话即可绑定。解除绑定后，卡片会显示当前继承的人格。' },
      h('div', { className: 'ab-workflow-scroll' }, h('div', { className: 'ab-bind-canvas', style: { minWidth: Math.max(528, ...all.map(n => n.pos.x + 194)), height: Math.max(230, ...all.map(n => n.pos.y + 84)) } },
        h('svg', { ref: plane, className: 'ab-bind-lines', 'aria-hidden': true }, sinks.map(s => {
          const p = sources.find(p => p.card.id === s.id)?.pos
          if (!p || !links.has(s.key)) return null
          return h('path', { key: s.key, d: wire(p, { x: s.pos.x, y: s.pos.y + 30 }) })
        }), preview && h('path', { className: 'ab-wire-preview', d: wire(preview.from, preview.to) })),
        sources.map(({key,card,pos}) => h('div', { key, ...place(key,pos) }, h('button', { type: 'button', className: 'ab-bind-node', 'data-persona': card.id, 'aria-pressed': card.id === selected, onClick: () => select(card.id) }, h('b', null, card.name), h('small', null, (card.tags || []).join(' · ') || card.id)), h('button', { className: 'ab-link-handle', type: 'button', ...portEvents(card, pos), 'aria-label': '连接角色卡 ' + card.name, title: '拖到目标建立绑定', onClick: () => select(card.id) }))),
        sinks.map(({key,target,id,pos,label}) => h('div', { key, ...place('t:'+key,pos), 'data-inlet': key, 'data-drop-active': preview?.hover === key || undefined }, h('button', { type: 'button', className: 'ab-bind-node', 'data-target': key, title: target ? targetLabel(target) : '默认人格', disabled: busy || !selected, onClick: () => bind(target, selected) }, h('b', null, label), h('small', null, (links.has(key) ? '' : '继承 · ') + (cards.find(c => c.id === id)?.name || '默认人格'))),
          h('i', { className: 'ab-inlet', 'aria-hidden': true }), target && links.has(key) && h('button', { type: 'button', className: 'ab-unlink', 'aria-label': '解除绑定', onClick: () => bind(target,null) }, '×')))))),
    h(Card, { title: '绑定到指定会话' },
      h('form', { className: 'ab-binding-form', onSubmit: e => { e.preventDefault(); if (fieldsReady && selected) bind(scope, selected) } },
        h('label', null, '平台', h('select', { className: 'ab-input', value: chosenPlatform, onChange: e => { setPlatform(e.target.value); setBot(''); setChannel('') } }, platforms.length ? platforms.map(p => h('option', { key: p, value: p }, p)) : h('option', { value: '' }, '请先接入机器人'))),
        h('label', null, '机器人', h('select', { className: 'ab-input', value: botId, onChange: e => { setBot(e.target.value); setChannel('') } }, h('option', { value: '' }, '此平台全部机器人'), bots.map(row => h('option', { key: row.id, value: row.id }, accountName(row, bots))))),
        h('label', null, '范围', h('select', { className: 'ab-input', value: type, onChange: e => { setType(e.target.value); setChannel('') } },
          h('option', { value: '' }, '全部会话'), ...Object.entries(kinds).map(([k,v]) => h('option', { key: k, value: k }, v)))),
        type && h('label', null, '已知会话', h('select', { className: 'ab-input', value: channels.some(c => c.kind === type && c.id === channel) ? channel : '', onChange: e => setChannel(e.target.value) }, h('option', { value: '' }, '选择或填写 ID'), channels.filter(c => c.kind === type).map(c => h('option', { key: c.id, value: c.id }, c.name || c.id)))),
        type && h('label', null, kinds[type] + ' ID', h('input', { required: true, className: 'ab-input', value: channel, onChange: e => setChannel(e.target.value) })),
        h('button', { type: 'submit', className: 'ab-btn primary', disabled: busy || !fieldsReady || !selected }, '绑定所选角色卡'))))
}
