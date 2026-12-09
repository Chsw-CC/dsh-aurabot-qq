import React, { useEffect, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { parsePersonaFrontMatter } from '../../../src/persona/frontmatter.ts'
import { formatMarketUpdatedAt } from './market-time.ts'

export function PersonaMarket({ toast, reload }) {
  const [market, setMarket] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState('')
  const [copy, setCopy] = useState(null)
  const [saved, setSaved] = useState(null)
  async function load(force = false) {
    setBusy(true)
    try {
      const next = await get('/persona/market' + (force ? '?force=1' : ''))
      setMarket(next)
      if (next.ok)
        setTag((value) => (next.cards.some((card) => card.tags?.includes(value)) ? value : ''))
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])

  async function show(card) {
    setBusy(true)
    try {
      const q = new URLSearchParams({ id: card.id, sha256: card.sha256 })
      const result = await get('/persona/market/preview?' + q)
      if (result.ok) setPreview({ ...card, raw: result.raw })
      else toast(result.message, 'err')
    } finally {
      setBusy(false)
    }
  }
  async function select(card, localId?: string) {
    setBusy(true)
    try {
      const activate = card.installed && localId === undefined
      const result = activate
        ? await post('/persona/use', { id: card.id })
        : await post('/persona/market/install', { id: card.id, sha256: card.sha256, localId })
      if (!result.ok) {
        toast(result.message, 'err')
        return
      }
      setCopy(null)
      setSaved(localId ? { id: localId, source: card.id } : null)
      toast(activate ? result.message : '人格已下载，可以立即使用', 'ok')
      await load()
      await reload()
    } finally {
      setBusy(false)
    }
  }
  const term = search.trim().toLowerCase()
  const cards = market?.cards || []
  const updatedAtLabel = formatMarketUpdatedAt(market?.generatedAt)
  const tags = Array.from(new Set<string>(cards.flatMap((card) => card.tags || [])))
  const visible = cards.filter(
    (card) =>
      (!tag || card.tags?.includes(tag)) &&
      [card.name, card.id, card.description, ...(card.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(term),
  )
  const previewMeta = preview
    ? parsePersonaFrontMatter(preview.name || preview.id || '', preview.raw || '')
    : null
  const previewName = previewMeta?.name || preview?.name || preview?.id || ''
  const previewDesc = previewMeta?.description || preview?.description || ''
  const previewTags = previewMeta?.tags?.length ? previewMeta.tags : preview?.tags || []
  const previewWakeWords = previewMeta?.wakeWords?.length
    ? previewMeta.wakeWords
    : preview?.wakeWords || []
  const previewInterests = previewMeta?.interests?.length ? previewMeta.interests : []
  const hasGroupStyle =
    previewMeta?.minRelevance !== undefined ||
    previewMeta?.minRecentMessages !== undefined ||
    previewMeta?.activeWindowSec !== undefined
  const previewBody = previewMeta?.body ?? preview?.raw ?? ''
  return (
    <section className="persona-square">
      <div hidden={Boolean(preview)}>
        <div className="ps-toolbar">
          {cards.length > 0 && (
            <div className="ps-tools">
              <input
                type="search"
                className="ps-search"
                aria-label="搜索人格"
                placeholder="搜索名称、设定或标签…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {tags.length > 0 && (
                <select
                  className="ps-select"
                  aria-label="按标签筛选"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                >
                  <option value="">全部标签</option>
                  {tags.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          <button type="button" className="ps-button" disabled={busy} onClick={() => load(true)}>
            刷新市场
          </button>
        </div>
        {updatedAtLabel && <p className="ps-updated">此数据最后更新于 {updatedAtLabel}</p>}
        {!market && <p>正在读取人格市场…</p>}
        {market && !market.ok && <p role="alert">{market.message}</p>}
        {market?.ok && !market.cards.length && <p>当前市场源还没有收录人格。</p>}
        {market?.cards?.length > 0 && !visible.length && <p>没有匹配的人格。</p>}
        <div className="ps-grid">
          {visible.map((card) => (
            <article key={card.id} className="ps-card">
              <div className="ps-ident">
                <h3>
                  <button className="ps-title" disabled={busy} onClick={() => show(card)}>
                    {card.name}
                  </button>
                </h3>
              </div>
              {card.description && <p className="ps-desc">{card.description}</p>}
              <div className="ps-tags">
                {card.tags?.map((t) => (
                  <span className="ps-tag" key={t}>
                    {t}
                  </span>
                ))}
              </div>
              <div className="ps-foot">
                {card.source && (
                  <a
                    className="ps-link"
                    href={card.source}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    仓库地址 ↗
                  </a>
                )}
                <div className="ps-actions">
                  <button className="ps-link" disabled={busy} onClick={() => show(card)}>
                    查看原文
                  </button>
                  {market.current === card.id && <span className="ps-status active">使用中</span>}
                  {market.current !== card.id && (
                    <button className="ps-button" disabled={busy} onClick={() => select(card)}>
                      {card.installed ? '使用本机人格' : '下载人格'}
                    </button>
                  )}
                </div>
              </div>
              {saved?.source === card.id && (
                <button
                  className="ps-button"
                  disabled={busy}
                  onClick={() => select({ id: saved.id, installed: true })}
                >
                  使用副本 {saved.id}
                </button>
              )}
            </article>
          ))}
        </div>
      </div>
      {preview && (
        <section className="ps-detail" aria-labelledby="persona-preview-title">
          <div className="ps-detail-bar">
            <button
              type="button"
              className="ps-button ps-back-btn"
              autoFocus
              onClick={() => {
                setPreview(null)
                setCopy(null)
              }}
            >
              ← 返回人格市场
            </button>
            {copy ? (
              <div className="ps-actions">
                <label>
                  本机人格 ID{' '}
                  <input
                    className="ps-search"
                    maxLength={40}
                    value={copy.id}
                    onChange={(e) => setCopy({ id: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="ps-button primary"
                  disabled={busy || !copy.id.trim()}
                  onClick={() => select(preview, copy.id.trim())}
                >
                  保存副本
                </button>
                <button
                  type="button"
                  className="ps-link"
                  disabled={busy}
                  onClick={() => setCopy(null)}
                >
                  取消
                </button>
              </div>
            ) : (
              <div className="ps-actions">
                {market?.current !== preview.id && (
                  <button
                    type="button"
                    className="ps-button primary"
                    disabled={busy}
                    onClick={() => select(preview)}
                  >
                    {preview.installed ? '使用本机人格' : '下载人格'}
                  </button>
                )}
                {preview.installed && (
                  <button
                    type="button"
                    className="ps-button"
                    disabled={busy}
                    onClick={() => setCopy({ id: preview.id.slice(0, 35) + '-copy' })}
                  >
                    另存为新人格
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="ps-structured">
            <div className="ps-detail-header">
              <div className="ps-ident">
                <h2 id="persona-preview-title">{previewName}</h2>
                <code>{preview.id}.md</code>
              </div>
            </div>
            <dl className="ps-meta-grid">
              <div className="ps-meta-item">
                <dt>人格名称</dt>
                <dd>{previewName || '未配置'}</dd>
              </div>
              <div className="ps-meta-item">
                <dt>人格简介</dt>
                <dd>{previewDesc || '未配置'}</dd>
              </div>
              <div className="ps-meta-item">
                <dt>标签</dt>
                <dd>
                  {previewTags.length > 0 ? (
                    <div className="ps-tags">
                      {previewTags.map((t) => (
                        <span className="ps-tag" key={t}>
                          {t}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="ps-empty">未配置</span>
                  )}
                </dd>
              </div>
              <div className="ps-meta-item">
                <dt>唤醒词</dt>
                <dd>
                  {previewWakeWords.length > 0 ? (
                    <div className="ps-tags">
                      {previewWakeWords.map((w) => (
                        <span className="ps-tag ps-wake-tag" key={w}>
                          {w}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="ps-empty">未配置</span>
                  )}
                </dd>
              </div>
              {previewInterests.length > 0 && (
                <div className="ps-meta-item">
                  <dt>感兴趣的话题</dt>
                  <dd>
                    <div className="ps-tags">
                      {previewInterests.map((item) => (
                        <span className="ps-tag" key={item}>
                          {item}
                        </span>
                      ))}
                    </div>
                  </dd>
                </div>
              )}
              {hasGroupStyle && (
                <div className="ps-meta-item">
                  <dt>群插话偏好</dt>
                  <dd>
                    {[
                      previewMeta?.minRelevance !== undefined
                        ? `相关度门槛 ${previewMeta.minRelevance === 0 ? '不看话题' : Math.round(previewMeta.minRelevance * 100) + '%'}`
                        : '',
                      previewMeta?.minRecentMessages !== undefined ||
                      previewMeta?.activeWindowSec !== undefined
                        ? `活跃度 ${previewMeta?.minRecentMessages ?? 3} 条 / ${previewMeta?.activeWindowSec ?? 300} 秒`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </div>
              )}
            </dl>
            <div className="ps-body-card">
              <div className="ps-body-label">正文</div>
              <div className="ps-body-content">{previewBody}</div>
            </div>
            <details className="ps-raw-box">
              <summary>查看原始 Markdown</summary>
              <pre className="ps-raw">{preview.raw}</pre>
            </details>
          </div>
        </section>
      )}
    </section>
  )
}
