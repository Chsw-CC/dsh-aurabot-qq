import React, { useEffect, useRef, useState } from '../../../../client/core/ui/react.ts'
import { API, get } from '../../../../client/core/api/api.ts'
import { confirmAction } from '../../../../client/core/ui/dialog.ts'
import { Card, Row, Switch } from '../../../../client/core/ui/ui.ts'

const base = '/output-style/meme-wiki'

export function MemeWiki({ enabled, onChange }: { enabled: boolean; onChange: (v: boolean) => void }) {
  const [count, setCount] = useState(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    let active = true
    if (enabled) get(base).then(r => { if (active) r.ok ? setCount(r.count) : setMessage(r.message) })
    return () => { active = false; request.current++ }
  }, [enabled])

  async function search() {
    const revision = ++request.current
    const response = await get(base + '/search?q=' + encodeURIComponent(query.trim()))
    if (revision !== request.current) return
    setHits(response.entries ?? null)
    setMessage(response.ok ? '' : response.message)
  }
  async function importFile(file?: File) {
    if (!file || busy) return
    if (file.size > 32 * 1024 * 1024) { setMessage('请选择 32 MiB 以内的文件。'); return }
    if (!await confirmAction(`用「${file.name}」替换本地梗知识库？`)) return
    setBusy(true)
    try {
      const r = await fetch(API + base + '/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
      const result = await r.json()
      if (!result.ok) throw Error(result.message || '文件导入失败')
      request.current++
      setCount(result.count); setHits(null); setMessage(`已导入 ${result.count} 条词条。`)
    } catch (e) { setMessage(e.message || '无法连接到词库。') }
    finally { setBusy(false) }
  }
  return <Card title="添加梗知识库" right={<Switch on={enabled} onChange={onChange} label="添加梗知识库" />}>
    {enabled && <>
      <Row label="本地词库" hint="导入 JSON 数组（每项包含 title、summary，可选 aliases），或含 memes 表的 SQLite 文件。导入会替换当前词库。">
        {count !== null && <span>{count} 条</span>}
        <input type="file" aria-label="导入本地词库" accept=".json,.db,.sqlite,.sqlite3" disabled={busy}
          onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void importFile(file) }} />
      </Row>
      <form onSubmit={e => { e.preventDefault(); void search() }}>
        <Row label="查询词条"><input className="ab-input" type="search" aria-label="词条名称或别名" value={query} maxLength={128}
          onChange={e => { request.current++; setHits(null); setQuery(e.target.value) }} />
          <button type="submit" className="ab-btn" disabled={!query.trim() || busy}>查询</button>
        </Row>
      </form>
      {hits && (hits.length ? <dl>{hits.map(hit => <React.Fragment key={hit.title}><dt>{hit.title}</dt><dd>{hit.summary}</dd></React.Fragment>)}</dl> : <p>未找到相关词条。</p>)}
      {message && <p role="status">{message}</p>}
    </>}
  </Card>
}
