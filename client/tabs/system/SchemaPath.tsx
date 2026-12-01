import React, { useState, useEffect } from '../../core/ui/react.ts'
import { API } from '../../core/api/api.ts'
import { Btn } from '../../core/ui/ui.ts'

export const PickerScope = React.createContext(null)

export function SchemaPath({ field, value, onChange }) {
  const scope = React.useContext(PickerScope)
  const [open, setOpen] = useState(false)
  const [dir, setDir] = useState('')
  const [entries, setEntries] = useState([])
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const options = field.path || {}
  const filters = options.filters || []
  const query = new URLSearchParams({
    id: scope?.id || '',
    instance: scope?.instance || '',
    field: JSON.stringify(scope?.trail || [field.key]),
    dir,
  })
  const url = API + '/modules/schema-files?' + query
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setEntries([])
    setError('')
    fetch(url, { signal: controller.signal, cache: 'no-store' })
      .then((r) => r.json())
      .then((r) => {
        if (controller.signal.aborted) return
        if (!r.ok) throw Error(r.message)
        setEntries(r.entries)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [open, url, revision])
  const select = (path) => {
    onChange(path)
    setOpen(false)
  }
  async function create(action, name, body?) {
    setBusy(true)
    setError('')
    try {
      const result = await (
        await fetch(url + '&' + new URLSearchParams({ action, name }), { method: 'POST', body })
      ).json()
      if (!result.ok) throw Error(result.message)
      if (result.path) select(result.path)
      else {
        setFolder('')
        refresh((n) => n + 1)
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ab-schema-path">
      <Btn onClick={() => setOpen(!open)}>
        {value ||
          (filters.includes('directory') ? (filters.length === 1 ? '选择目录' : '选择文件或目录') : '选择文件')}
      </Btn>
      {open && (
        <>
          <small>{'data/files/' + dir}</small>
          {dir && (
            <Btn small onClick={() => setDir(dir.split('/').slice(0, -1).join('/'))}>
              上一级
            </Btn>
          )}
          {entries.map((entry) => {
            const path = [dir, entry.name].filter(Boolean).join('/')
            return (
              <Btn
                small
                key={entry.name}
                onClick={() => (entry.directory ? setDir(path) : select('data/files/' + path))}
              >
                {entry.name + (entry.directory ? '/' : '')}
              </Btn>
            )
          })}
          {dir && filters.includes('directory') && (
            <Btn onClick={() => select('data/files/' + dir)}>选择当前目录</Btn>
          )}
          {options.allowCreate && (
            <>
              {(!filters.length || filters.some((f) => f !== 'directory')) && (
                <input
                  type="file"
                  aria-label={'上传' + field.label}
                  disabled={busy}
                  accept={
                    filters.includes('file')
                      ? undefined
                      : filters.filter((f) => f.startsWith('.')).join(',') || undefined
                  }
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) create('upload', file.name, file)
                  }}
                />
              )}
              <div className="ab-flex">
                <input
                  className="ab-input"
                  aria-label="新目录名称"
                  placeholder="新目录名称"
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                />
                <Btn small disabled={busy || !folder.trim()} onClick={() => create('mkdir', folder.trim())}>
                  创建目录
                </Btn>
              </div>
            </>
          )}
          {busy && <small role="status">正在保存文件…</small>}
          {error && <small role="alert">{error}</small>}
        </>
      )}
    </div>
  )
}
