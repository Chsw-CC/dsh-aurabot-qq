import React, { useState, useEffect, useRef } from './react.ts'
import { get, post } from '../api/api.ts'
import { Btn } from './ui.ts'
export function VersionDialog({
  name,
  current,
  plugin = null,
  capabilities = '',
  onConfirm,
  onClose,
}) {
  const dialog = useRef(null as HTMLDialogElement | null)
  const [versions, setVersions] = useState([] as string[])
  const [target, select] = useState('')
  const [warning, warn] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    const element = dialog.current
    element?.showModal?.()
    async function load() {
      try {
        const response = plugin
          ? await post('/modules/community/versions', { id: plugin.id })
          : await get('/panel/v2/versions')
        if (!alive) return
        if (!response.ok) throw Error(response.message)
        setVersions(response.versions)
        select(response.versions[0] || '')
        if (!response.versions.length) warn('没有可校验的发行包，当前版本保持不变。')
      } catch (error) {
        if (!alive) return
        warn(error.message || '获取历史版本失败')
        if (plugin && !plugin.blocked) {
          setVersions([plugin.version])
          select(plugin.version)
        }
      }
    }
    void load()
    return () => {
      alive = false
      element?.close?.()
    }
  }, [])
  const action = current === target ? '重新安装' : '安装所选版本'
  return (
    <dialog
      aria-label={'选择版本 · ' + name}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      style={{
        width: 'min(440px,92vw)',
        boxSizing: 'border-box',
        overflowWrap: 'anywhere',
        maxHeight: '90dvh',
        background: 'var(--ab-card,#fff)',
        color: 'var(--ab-text)',
        border: '1px solid var(--ab-line)',
        borderRadius: 16,
        padding: 'clamp(14px,4vw,24px)',
      }}
    >
      <h3 style={{ marginTop: 0 }}>{name} · 选择版本</h3>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
          gap: 14,
          alignItems: 'center',
        }}
      >
        <div>
          当前版本<div style={{ overflowWrap: 'anywhere', marginTop: 8 }}>{current}</div>
        </div>
        <label>
          目标版本
          <select
            value={target}
            className="ab-select"
            style={{
              display: 'block',
              marginTop: 6,
              width: '100%',
              font: 'inherit',
              padding: 6,
              boxSizing: 'border-box',
            }}
            disabled={busy || !versions.length}
            onChange={(e) => select(e.target.value)}
          >
            {versions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {capabilities && <p>市场列出的用途与权限 · {capabilities}</p>}
      <p className="ab-muted">
        {plugin
          ? '社区插件未经人工审核。安装会覆盖本地文件，旧版本可能不兼容现有数据。'
          : '仅支持 DSH 配置档安装。更换版本将重载框架，历史版本可能无法读取新版数据。'}
        请先备份。
      </p>
      {warning && <p role="alert">{warning}</p>}
      <div className="ab-flex" style={{ justifyContent: 'flex-end' }}>
        <Btn disabled={busy} kind="ghost" onClick={onClose}>
          取消
        </Btn>
        <Btn
          disabled={!target || busy}
          kind="primary"
          onClick={async () => {
            setBusy(true)
            try {
              await onConfirm(target)
              onClose()
            } catch (e) {
              warn(e.message || '安装失败，请检查当前版本')
              setBusy(false)
            }
          }}
        >
          {busy ? '正在安装…' : !target && !warning ? '读取中…' : action}
        </Btn>
      </div>
    </dialog>
  )
}
