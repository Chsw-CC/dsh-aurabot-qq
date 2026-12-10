import React, { useEffect, useState } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { confirmAction } from '../../../../client/core/ui/dialog.ts'
import { BoundField, Btn, Card, Row, Switch } from '../../../../client/core/ui/ui.ts'

interface WishItem {
  id: string
  title: string
  description: string
  scriptId: string
  code: string
  requestedBy: 'ai' | 'owner'
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  createdAt: string
  updatedAt: string
  approvedAt?: string
  installedFile?: string
  rejectReason?: string
  error?: string
}

interface WishStats {
  total: number
  pending: number
  approved: number
  rejected: number
  failed: number
}

const STATUS_META: Record<WishItem['status'], { label: string; color: string; bg: string }> = {
  pending: {
    label: '待审核',
    color: 'var(--warn, #d97706)',
    bg: 'color-mix(in srgb, var(--warn, #d97706) 14%, transparent)',
  },
  approved: {
    label: '已写入',
    color: 'var(--ok, #16a34a)',
    bg: 'color-mix(in srgb, var(--ok, #16a34a) 14%, transparent)',
  },
  failed: {
    label: '加载失败',
    color: 'var(--err, #dc2626)',
    bg: 'color-mix(in srgb, var(--err, #dc2626) 14%, transparent)',
  },
  rejected: {
    label: '已拒绝',
    color: 'var(--mute)',
    bg: 'color-mix(in srgb, var(--mute) 14%, transparent)',
  },
}

export function ModuleWishPanel({ draft, setDraft, toast, go, reload }) {
  const saved = (draft.ext?.['module-wish'] || {}) as {
    autoEnableOnApprove?: boolean
    allowChatApprove?: boolean
  }
  const autoEnableOnApprove = saved.autoEnableOnApprove !== false
  const allowChatApprove = saved.allowChatApprove !== false

  const change = (patch: Partial<typeof saved>) =>
    setDraft((current) => ({
      ...current,
      ext: {
        ...current.ext,
        'module-wish': { ...current.ext?.['module-wish'], ...patch },
      },
    }))

  const [filter, setFilter] = useState(
    'all' as 'all' | 'pending' | 'approved' | 'failed' | 'rejected',
  )
  const [items, setItems] = useState([] as WishItem[])
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    failed: 0,
  } as WishStats)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [expanded, setExpanded] = useState({} as Record<string, boolean>)
  const [codeDrafts, setCodeDrafts] = useState({} as Record<string, string>)

  async function loadList(nextFilter = filter) {
    setLoading(true)
    try {
      const res = (await get('/module-wish/list?status=' + encodeURIComponent(nextFilter))) as {
        ok?: boolean
        items?: WishItem[]
        stats?: WishStats
      }
      if (res?.ok) {
        const list = Array.isArray(res.items) ? res.items : []
        setItems(list)
        if (res.stats) setStats(res.stats)
        setExpanded((prev) => {
          const next = { ...prev }
          for (const item of list) {
            if (item.status === 'pending' && !(item.id in next)) next[item.id] = true
          }
          return next
        })
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadList(filter)
  }, [filter])

  async function saveCode(item: WishItem) {
    const code = codeDrafts[item.id]
    if (code === undefined) return
    setBusyId(item.id)
    try {
      const res = await post('/module-wish/update', { id: item.id, code })
      if (!res?.ok) throw new Error(res?.message || '保存失败')
      setCodeDrafts((prev) => {
        const next = { ...prev }
        delete next[item.id]
        return next
      })
      toast?.(`已保存「${item.title}」的代码修改`, 'ok')
      await loadList(filter)
    } catch (error) {
      toast?.(error instanceof Error ? error.message : '保存失败', 'err')
    } finally {
      setBusyId('')
    }
  }

  async function approveItem(item: WishItem) {
    const editedCode = codeDrafts[item.id]
    const actionLabel = item.status === 'approved' ? '重新覆盖写入' : '同意并写入'
    const confirmed = await confirmAction(
      `确定${actionLabel}「${item.title}」到 data/modules/${item.scriptId}.js 吗？`,
    )
    if (!confirmed) return
    setBusyId(item.id)
    try {
      const res = await post('/module-wish/approve', {
        id: item.id,
        ...(editedCode !== undefined ? { code: editedCode } : {}),
        autoEnable: autoEnableOnApprove,
      })
      if (!res?.ok) throw new Error(res?.message || '写入失败')
      setCodeDrafts((prev) => {
        const next = { ...prev }
        delete next[item.id]
        return next
      })
      toast?.(res.message || `已写入 data/modules/${item.scriptId}.js`, 'ok')
      await loadList(filter)
      await reload?.()
    } catch (error) {
      toast?.(error instanceof Error ? error.message : '写入失败', 'err')
      await loadList(filter)
    } finally {
      setBusyId('')
    }
  }

  async function rejectItem(item: WishItem) {
    if (!(await confirmAction(`确定拒绝心愿「${item.title}」吗？`))) return
    setBusyId(item.id)
    try {
      const res = await post('/module-wish/reject', { id: item.id })
      if (!res?.ok) throw new Error(res?.message || '操作失败')
      toast?.(`已拒绝「${item.title}」`, 'ok')
      await loadList(filter)
    } catch (error) {
      toast?.(error instanceof Error ? error.message : '拒绝失败', 'err')
    } finally {
      setBusyId('')
    }
  }

  async function deleteItem(item: WishItem) {
    if (
      !(await confirmAction(
        `确定从心愿单删除「${item.title}」这条记录吗？（已写入的脚本文件不受影响）`,
      ))
    )
      return
    setBusyId(item.id)
    try {
      const res = await post('/module-wish/delete', { id: item.id })
      if (!res?.ok) throw new Error(res?.message || '删除失败')
      toast?.(`已删除记录「${item.title}」`, 'ok')
      await loadList(filter)
    } catch (error) {
      toast?.(error instanceof Error ? error.message : '删除失败', 'err')
    } finally {
      setBusyId('')
    }
  }

  const filterTabs: Array<{ id: typeof filter; label: string; count: number }> = [
    { id: 'all', label: '全部', count: stats.total },
    { id: 'pending', label: '待审核', count: stats.pending },
    { id: 'approved', label: '已写入', count: stats.approved },
    { id: 'failed', label: '加载失败', count: stats.failed },
    { id: 'rejected', label: '已拒绝', count: stats.rejected },
  ]

  return (
    <div className="ab-grid">
      <Card
        title="审核与写入策略"
        desc="仅在主人私聊中向 AI 开放心愿单工具。AI 提交的单文件脚本不会直接落盘，需经主人审阅同意后才写入 data/modules/<id>.js。"
      >
        <Row
          label="同意写入后自动启用脚本"
          hint="开启后，批准心愿会自动启用并立即热加载该单文件脚本；加载报错会自动回滚。"
        >
          <BoundField path="ext.module-wish.autoEnableOnApprove" draft={draft} setDraft={setDraft}>
            <Switch
              on={autoEnableOnApprove}
              title="同意写入后自动启用脚本"
              onChange={(value) => change({ autoEnableOnApprove: value })}
            />
          </BoundField>
        </Row>
        <Row
          label="允许主人私聊回复直接同意"
          hint="关闭后只能通过本页按钮或 /wish approve <id> 写入，AI 无法通过对话工具直接落盘。"
        >
          <BoundField path="ext.module-wish.allowChatApprove" draft={draft} setDraft={setDraft}>
            <Switch
              on={allowChatApprove}
              title="允许主人私聊回复直接同意"
              onChange={(value) => change({ allowChatApprove: value })}
            />
          </BoundField>
        </Row>
      </Card>

      <Card
        title="心愿单列表"
        desc={`共 ${stats.total} 条 · 待审核 ${stats.pending} 条 · 已写入 ${stats.approved} 条`}
        right={
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn small kind="ghost" onClick={() => go?.('modules')}>
              已安装脚本
            </Btn>
            <Btn small kind="ghost" disabled={loading} onClick={() => void loadList(filter)}>
              {loading ? '刷新中…' : '刷新'}
            </Btn>
          </div>
        }
      >
        <div
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 14,
          }}
        >
          {filterTabs.map((tabItem) => (
            <Btn
              key={tabItem.id}
              small
              kind={filter === tabItem.id ? 'primary' : 'ghost'}
              onClick={() => setFilter(tabItem.id)}
            >
              {`${tabItem.label} (${tabItem.count})`}
            </Btn>
          ))}
        </div>

        {!items.length ? (
          <p className="ab-note" style={{ margin: 0 }}>
            {loading
              ? '正在加载心愿单…'
              : '暂无心愿单记录。在主人私聊里直接告诉 AI「帮我写个 xxx 小脚本」，或让它提出自己想要的新功能，草案就会出现在这里等待你审核。'}
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {items.map((item) => {
              const meta = STATUS_META[item.status] || STATUS_META.pending
              const isOpen = Boolean(expanded[item.id])
              const currentCode = codeDrafts[item.id] ?? item.code
              const dirty = codeDrafts[item.id] !== undefined && codeDrafts[item.id] !== item.code
              const busy = busyId === item.id
              return (
                <div
                  key={item.id}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 12,
                    padding: 14,
                    background: 'var(--bg-soft, var(--card))',
                    display: 'grid',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'grid', gap: 4 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <strong style={{ fontSize: 15 }}>{item.title}</strong>
                        <code
                          style={{
                            fontSize: 12,
                            padding: '2px 6px',
                            borderRadius: 6,
                            background: 'var(--card)',
                            border: '1px solid var(--line)',
                          }}
                        >
                          {`data/modules/${item.scriptId}.js`}
                        </code>
                        <span
                          style={{
                            fontSize: 12,
                            padding: '2px 8px',
                            borderRadius: 999,
                            color: meta.color,
                            background: meta.bg,
                            fontWeight: 600,
                          }}
                        >
                          {meta.label}
                        </span>
                        <span style={{ fontSize: 12, color: 'var(--mute)' }}>
                          {item.requestedBy === 'owner' ? '主人提出' : 'AI 提出'} · {item.id}
                        </span>
                      </div>
                      {item.description ? (
                        <div
                          style={{
                            fontSize: 13,
                            color: 'var(--ink-2, var(--mute))',
                          }}
                        >
                          {item.description}
                        </div>
                      ) : null}
                      <div style={{ fontSize: 12, color: 'var(--mute)' }}>
                        更新于 {new Date(item.updatedAt || item.createdAt).toLocaleString()}
                        {item.approvedAt
                          ? ` · 写入于 ${new Date(item.approvedAt).toLocaleString()}`
                          : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Btn
                        small
                        kind="ghost"
                        onClick={() =>
                          setExpanded((prev) => ({
                            ...prev,
                            [item.id]: !prev[item.id],
                          }))
                        }
                      >
                        {isOpen ? '收起代码' : '查看 / 编辑代码'}
                      </Btn>
                      {dirty ? (
                        <Btn small kind="ghost" disabled={busy} onClick={() => void saveCode(item)}>
                          保存修改
                        </Btn>
                      ) : null}
                      <Btn
                        small
                        kind="primary"
                        disabled={busy}
                        onClick={() => void approveItem(item)}
                      >
                        {busy
                          ? '处理中…'
                          : item.status === 'approved'
                            ? '重新写入脚本'
                            : '同意并写入脚本'}
                      </Btn>
                      {item.status === 'approved' ? (
                        <Btn small kind="ghost" onClick={() => go?.('ext:' + item.scriptId)}>
                          前往配置
                        </Btn>
                      ) : null}
                      {item.status === 'pending' || item.status === 'failed' ? (
                        <Btn
                          small
                          kind="ghost"
                          disabled={busy}
                          onClick={() => void rejectItem(item)}
                        >
                          拒绝
                        </Btn>
                      ) : null}
                      <Btn small kind="ghost" disabled={busy} onClick={() => void deleteItem(item)}>
                        删除
                      </Btn>
                    </div>
                  </div>

                  {item.error ? (
                    <p className="ab-note err" style={{ margin: 0 }}>
                      上次加载失败（已自动回滚）：{item.error}
                    </p>
                  ) : null}
                  {item.rejectReason ? (
                    <p className="ab-note" style={{ margin: 0 }}>
                      拒绝原因：{item.rejectReason}
                    </p>
                  ) : null}

                  {isOpen ? (
                    <textarea
                      className="ab-input"
                      rows={12}
                      spellCheck={false}
                      aria-label={`${item.title} 脚本代码`}
                      style={{
                        width: '100%',
                        fontFamily: 'var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace)',
                        fontSize: 12,
                        lineHeight: 1.5,
                        resize: 'vertical',
                      }}
                      value={currentCode}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        setCodeDrafts((prev) => ({
                          ...prev,
                          [item.id]: value,
                        }))
                      }}
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
