import React from '../../../../client/core/ui/react.ts'
import { useState, useEffect, useRef, useCallback } from '../../../../client/core/ui/react.ts'
import { get } from '../../../../client/core/api/api.ts'
import { fmtBytes } from '../../../../client/core/ui/format.ts'
import { LogLine } from '../../../../client/core/log.ts'
import { Btn, Empty, Seg, Select, Switch } from '../../../../client/core/ui/ui.ts'
import styles from './panel.css'
function Logs({ st }) {
  const listRef = useRef(null)
  const [items, setItems] = useState(null)
  const [level, setLevel] = useState('all')
  const [needle, setNeedle] = useState('')
  const [failure, setFailure] = useState('')
  const [area, setArea] = useState('')
  const [auto, setAuto] = useState(true)
  const [view, setView] = useState('live')
  const [files, setFiles] = useState([])
  const [file, setFile] = useState('')
  const [lines, setLines] = useState([])
  const load = useCallback(
    () =>
      get('/logs?limit=400&level=debug&area=' + encodeURIComponent(area))
        .then((r) => {
          setItems(r.entries || [])
          setFailure('')
        })
        .catch(() => setFailure('日志读取失败，请重试。')),
    [area],
  )
  useEffect(() => {
    load()
    if (!auto) return
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load, auto])
  const openFile = (name) => {
    setFile(name)
    setLines([])
    get('/logs/tail?name=' + encodeURIComponent(name))
      .then((r) => setLines(r.lines || []))
      .catch(() => setLines([]))
  }
  useEffect(() => {
    if (view !== 'files') return
    get('/logs/files')
      .then((r) => {
        const list = r.files || []
        setFiles(list)
        if (!file && list[0]) openFile(list[0].name)
      })
      .catch(() => setFiles([]))
  }, [view])
  const latest = items?.[items.length - 1]
  useEffect(() => {
    if (auto && listRef.current) listRef.current.scrollTop = 0
  }, [auto, latest?.time, latest?.text, view])
  const visible = items?.filter(
    (e) =>
      (level === 'all' || e.level === level) &&
      [e.text, e.area, e.time].join(' ').toLowerCase().includes(needle.trim().toLowerCase()),
  )
  return (
    <section className="ab-card v2-log-page">
      <style>{styles}</style>
      <div className="ab-log-toolbar">
        <Seg
          value={view}
          onChange={setView}
          options={[
            { value: 'live', label: '实时' },
            { value: 'files', label: '文件' },
          ]}
        />
        {view === 'live' && (
          <Seg
            value={level}
            onChange={setLevel}
            options={['all', 'info', 'warn', 'error'].map((value) => ({
              value,
              label: value === 'all' ? '全部' : value.toUpperCase(),
            }))}
          />
        )}
        {view === 'live' && (
          <input
            type="search"
            className="ab-input"
            placeholder="过滤关键字"
            aria-label="过滤关键字"
            value={needle}
            onChange={(e) => setNeedle(e.target.value)}
            data-empty={(needle ?? '') === '' || undefined}
          />
        )}
        <Select
          value={area}
          onChange={setArea}
          width={130}
          options={[
            ['', '所有模块'],
            ['core', '核心'],
            ['modules', '插件管理'],
            ['chat', '聊天'],
            ['adapter', '平台适配器'],
            ['sticker', '表情'],
            ['voice', '语音'],
            ['imagegen', '生图'],
            ['speakup', '搭话'],
          ].map(([value, label]) => ({ value, label }))}
        />
        <span className="ab-switch-row">
          <Switch on={auto} onChange={setAuto} />
          <span className="ab-muted ab-small">跟随最新</span>
        </span>
      </div>
      {failure && (
        <p role="alert">
          {failure}
          <Btn onClick={load}>重试</Btn>
        </p>
      )}
      {view === 'files' ? (
        <div>
          <div className="ab-flex" style={{ marginBottom: 8 }}>
            <Select
              value={file}
              onChange={openFile}
              width={260}
              options={files.map((f) => ({ value: f.name, label: f.name + ' · ' + fmtBytes(f.size) }))}
            />
            <Btn small kind="ghost" onClick={() => file && openFile(file)}>
              刷新
            </Btn>
          </div>
          {lines.length === 0 ? (
            <Empty text="没有日志文件，或文件还是空的" />
          ) : (
            <div className="ab-logs ab-log-file-lines">
              {lines.map((line, i) => (
                <div key={i} className="ab-log-raw">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : items === null ? (
        <Empty icon="⏳" text="加载中…" />
      ) : !visible.length ? (
        <Empty text="没有符合条件的日志" />
      ) : (
        <div className="ab-logs" ref={listRef}>
          {visible
            .slice()
            .reverse()
            .map((e, i) => (
              <LogLine key={i} e={e} />
            ))}
        </div>
      )}
    </section>
  )
}

export { Logs }
