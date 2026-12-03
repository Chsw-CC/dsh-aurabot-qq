import React, { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'

export function PersonaMarket({ toast, reload }) {
  const [market, setMarket] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState('')
  const dialog = useRef(null)
  const [copy, setCopy] = useState(null)
  const [saved, setSaved] = useState(null)
  async function load(force = false) {
    setBusy(true)
    try {
      const next = await get('/persona/market' + (force ? '?force=1' : ''))
      setMarket(next)
      if (next.ok) setTag(value => next.cards.some(card => card.tags?.includes(value)) ? value : '')
      setPreview(null)
    } finally { setBusy(false) }
  }
  useEffect(() => { void load() }, [])
  useEffect(() => {
    if (preview && !dialog.current.open) dialog.current.showModal()
    if (!preview && dialog.current.open) dialog.current.close()
  }, [preview])

  async function show(card) {
    setBusy(true)
    try {
      const q = new URLSearchParams({ id: card.id, sha256: card.sha256 })
      const result = await get('/persona/market/preview?' + q)
      if (result.ok) setPreview({ ...card, raw: result.raw })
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
  const cards = market?.cards || []
  const tags = Array.from(new Set<string>(cards.flatMap(card => card.tags || [])))
  const visible = cards.filter(card => (!tag || card.tags?.includes(tag)) &&
    [card.name, card.id, card.description, ...(card.tags || [])].join(' ').toLowerCase().includes(term))
  return <section className="persona-square">
    <div className="ps-heading"><h2>人格广场</h2><button className="ps-button" disabled={busy} onClick={() => load(true)}>刷新市场</button></div>
    {!market && <p>正在读取人格市场…</p>}
    {market && !market.ok && <p role="alert">{market.message}</p>}
    {market?.ok && !market.cards.length && <p>当前市场源还没有收录人格。</p>}
    {cards.length > 0 && <div className="ps-tools">
      <input type="search" className="ps-search" aria-label="搜索人格" placeholder="搜索名称、设定或标签…" value={search} onChange={e => setSearch(e.target.value)} />
      {tags.length > 0 && <select className="ps-select" aria-label="按标签筛选" value={tag} onChange={e => setTag(e.target.value)}>
        <option value="">全部标签</option>{tags.map(value => <option key={value}>{value}</option>)}
      </select>}
    </div>}
    {market?.cards?.length > 0 && !visible.length && <p>没有匹配的人格。</p>}
    <div className="ps-grid">{visible.map(card => <article key={card.id} className="ps-card">
      <div className="ps-head"><span className="ps-mark" aria-hidden="true">{Array.from(String(card.name))[0]}</span>
        <div className="ps-ident"><h3>{card.name}</h3><code>{card.id}</code></div>
        {card.installed && <span className={'ps-status' + (card.id === market.current ? ' active' : '')}>{card.id === market.current ? '● 使用中' : '已下载'}</span>}
      </div>
      {card.description && <p className="ps-desc">{card.description}</p>}
      <div className="ps-tags">{card.tags?.map(t => <span className="ps-tag" key={t}>{t}</span>)}</div>
      <div className="ps-foot"><span className="ps-size">Markdown · {(card.size / 1024).toFixed(1)} KB</span><div className="ps-actions">
        <button className="ps-link" disabled={busy} onClick={() => show(card)}>查看原文</button>
        {market.current !== card.id && <button className="ps-button" disabled={busy} onClick={() => select(card)}>{card.installed ? '使用本机人格' : '下载人格'}</button>}
      </div></div>
      {saved?.source === card.id && <button className="ps-button" disabled={busy} onClick={() => select({ id: saved.id, installed: true })}>使用副本 {saved.id}</button>}
    </article>)}</div>
    <dialog className="ps-dialog" ref={dialog} aria-labelledby="persona-preview-title" onClose={() => { setPreview(null); setCopy(null) }}>
      {preview && <><div className="ps-heading"><div className="ps-ident"><h3 id="persona-preview-title">{preview.name}</h3><code>{preview.id}.md</code></div>
        <button className="ps-button" autoFocus onClick={() => dialog.current.close()}>关闭</button></div>
        <pre className="ps-raw">{preview.raw}</pre>
        {copy ? <div className="ps-actions">
          <label>本机人格 ID <input className="ps-search" maxLength={40} value={copy.id} onChange={e => setCopy({ id: e.target.value })} /></label>
          <button className="ps-button primary" disabled={busy || !copy.id.trim()} onClick={() => select(preview, copy.id.trim())}>保存副本</button>
          <button className="ps-link" disabled={busy} onClick={() => setCopy(null)}>取消</button>
        </div> : <div className="ps-actions">
          {market?.current !== preview.id && <button className="ps-button primary" disabled={busy} onClick={() => select(preview)}>{preview.installed ? '使用本机人格' : '下载人格'}</button>}
          {preview.installed && <button className="ps-button" disabled={busy} onClick={() => setCopy({ id: preview.id.slice(0, 35) + '-copy' })}>另存为新人格</button>}
        </div>}
      </>}
    </dialog>
  </section>
}
