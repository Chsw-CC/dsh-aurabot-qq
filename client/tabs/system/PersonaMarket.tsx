import React, { useEffect, useState } from '../../core/ui/react.ts'
import { Btn, Card } from '../../core/ui/ui.ts'
import { get, post } from '../../core/api/api.ts'

export function PersonaMarket({ toast, reload }) {
  const [market, setMarket] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [copy, setCopy] = useState(null)
  const [saved, setSaved] = useState(null)
  async function load(force = false) {
    setBusy(true)
    try {
      setMarket(await get('/persona/market' + (force ? '?force=1' : '')))
      setPreview(null)
    } finally { setBusy(false) }
  }
  useEffect(() => { void load() }, [])

  async function show(card) {
    if (preview?.id === card.id) { setPreview(null); return }
    setBusy(true)
    try {
      const q = new URLSearchParams({ id: card.id, sha256: card.sha256 })
      const result = await get('/persona/market/preview?' + q)
      if (result.ok) setPreview({ id: card.id, raw: result.raw })
      else toast(result.message, 'err')
    } finally { setBusy(false) }
  }
  async function select(card, localId?: string) {
    setBusy(true)
    try {
      const activate = card.installed && localId === undefined
      const result = activate ? await post('/persona/use', { id: card.id })
        : await post('/persona/market/install', { id: card.id, sha256: card.sha256, localId })
      if (!result.ok) { toast(result.message, 'err'); return }
      setCopy(null)
      setSaved(localId ? { id: localId, source: card.id } : null)
      toast(activate ? result.message : '人格已下载，可以立即使用', 'ok')
      await load()
      await reload()
    } finally { setBusy(false) }
  }
  const term = search.trim().toLowerCase()
  const visible = (market?.cards || []).filter(card => (card.name + ' ' + card.id).toLowerCase().includes(term))
  return <Card title="人格市场" right={<Btn small disabled={busy} onClick={() => load(true)}>刷新</Btn>}>
    {!market && <p>正在读取人格市场…</p>}
    {market && !market.ok && <p role="alert">{market.message}</p>}
    {market?.ok && !market.cards.length && <p>当前市场源还没有收录人格。</p>}
    {market?.cards?.length > 0 && <input type="search" className="ab-input" aria-label="搜索人格" placeholder="搜索人格名称或 ID" value={search} onChange={e => setSearch(e.target.value)} />}
    {market?.cards?.length > 0 && !visible.length && <p>没有匹配的人格。</p>}
    {visible.map(card => <div key={card.id} className="ab-card">
      <h3>{card.name}</h3>
      <div className="ab-small ab-muted">{card.id}</div>
      <div className="ab-flex">
        <Btn small disabled={busy} onClick={() => show(card)}>{preview?.id === card.id ? '收起内容' : '查看人格文件'}</Btn>
        <Btn small kind="primary" disabled={busy || (card.installed && market.current === card.id)} onClick={() => select(card)}>
          {card.installed ? (market.current === card.id ? '使用中' : '使用本机人格') : '下载人格'}
        </Btn>
        {card.installed && <Btn small disabled={busy} onClick={() => setCopy({ source: card.id, id: card.id.slice(0, 35) + '-copy' })}>另存为新人格</Btn>}
      </div>
      {copy?.source === card.id && <div className="ab-flex">
        <label>本机人格 ID <input className="ab-input" maxLength={40} value={copy.id} onChange={e => setCopy({ ...copy, id: e.target.value })} /></label>
        <Btn small disabled={busy || !copy.id.trim()} onClick={() => select(card, copy.id.trim())}>保存副本</Btn>
        <Btn small disabled={busy} onClick={() => setCopy(null)}>取消</Btn>
      </div>}
      {saved?.source === card.id && <Btn small disabled={busy} onClick={() => select({ id: saved.id, installed: true })}>使用副本 {saved.id}</Btn>}
      {preview?.id === card.id && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{preview.raw}</pre>}
    </div>)}
  </Card>
}
