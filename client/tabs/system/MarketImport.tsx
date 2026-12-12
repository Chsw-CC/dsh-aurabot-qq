import React, { useRef, useState } from '../../core/ui/react.ts'
import { post } from '../../core/api/api.ts'

export function MarketImport({ kind, toast, reload, open, onImported }) {
  const script = kind === 'script'
  const title = script ? '点击导入本地 JS 脚本' : '点击导入本地人格'
  const accept = script ? '.js,.mjs' : '.md,.markdown'
  const input = useRef(null)
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [saved, setSaved] = useState('')

  async function upload(files: FileList) {
    if (!files?.length || locked.current) return
    if (files.length !== 1) return toast('每次请选择一个文件', 'err')
    const file = files[0]
    if (!(script ? /\.m?js$/i : /\.(?:md|markdown)$/i).test(file.name))
      return toast('请选择 ' + accept.replace(',', ' 或 ') + ' 文件', 'err')
    if (file.size > 256 * 1024) return toast('文件不能超过 256 KiB', 'err')
    locked.current = true
    setBusy(true)
    setSaved('')
    try {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!raw.trim() || raw.includes('\0')) return toast('请选择非空的 UTF-8 文本文件', 'err')
      const result = await post(script ? '/modules/scripts/import' : '/persona/import', {
        filename: file.name,
        raw,
      })
      if (!result.ok) return toast(result.message || '导入失败', 'err')
      toast(result.message, 'ok')
      onImported(result.id)
      try {
        await reload()
        setSaved(result.id)
      } catch {
        toast('已导入，请刷新页面查看', 'err')
      }
    } catch {
      toast('无法读取文件，请确认文件为 UTF-8 编码', 'err')
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return (
    <div
      className={'ps-import' + (dragging ? ' is-dragging' : '')}
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
        if (!busy) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        ))
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        void upload(event.dataTransfer.files)
      }}
    >
      <input
        hidden
        ref={input}
        type="file"
        accept={accept}
        aria-label={title}
        onChange={(event) => {
          void upload(event.currentTarget.files)
          event.currentTarget.value = ''
        }}
      />
      <button
        type="button"
        className="ps-import-pick"
        disabled={busy}
        aria-label={title}
        onClick={() => input.current?.click()}
      >
        <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden="true">
          <path
            d="M6 27H48M27 6V48"
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="6 8 14 8 6"
          />
        </svg>
        <strong>{busy ? '正在导入…' : dragging ? '松开即可导入' : title}</strong>
        <span>
          {script ? '或拖入 .js / .mjs 文件，导入后默认停用' : '或拖入 .md / .markdown 人格文件'}
        </span>
      </button>
      {saved && open && (
        <button type="button" className="ps-button" onClick={() => open(saved)}>
          {script ? '前往配置' : '前往人格管理'}
        </button>
      )}
    </div>
  )
}
