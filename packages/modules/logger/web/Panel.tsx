import React from '../../../../client/core/ui/react.ts'
import { useState, useEffect, useRef } from '../../../../client/core/ui/react.ts'
import { panelGet, post } from '../../../../client/core/api/api.ts'
import { fmtBytes } from '../../../../client/core/ui/format.ts'
import { LogLine } from '../../../../client/core/log.ts'
import { Btn, Empty, Seg, Select, Switch } from '../../../../client/core/ui/ui.ts'
import styles from './panel.css'

function useLogRows(path: string, field: string, poll = false) {
  const [state, setState] = useState(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!path) return
    let active = true
    let timer
    const requests = new Set<AbortController>()
    async function load() {
      const response = await panelGet(path, { registry: requests })
      if (!active) return
      if (response?.ok === false || !Array.isArray(response?.[field])) {
        setState((previous) => ({
          path,
          rows: previous?.path === path ? previous.rows : null,
          at: previous?.path === path ? previous.at : null,
          error: response?.message || '响应中缺少日志数据',
        }))
      } else {
        setState({ path, rows: response[field], at: new Date().toLocaleTimeString(), error: '' })
      }
      if (poll) timer = setTimeout(load, 3000)
    }
    void load()
    return () => {
      active = false
      clearTimeout(timer)
      for (const request of requests) request.abort()
    }
  }, [path, field, poll, revision])
  return { ...(state?.path === path ? state : {}), retry: () => setRevision((n) => n + 1) }
}

function Logs({ st }) {
  const listRef = useRef(null)
  const [level, setLevel] = useState('all')
  const [needle, setNeedle] = useState('')
  const [area, setArea] = useState('')
  const [auto, setAuto] = useState(true)
  const [view, setView] = useState('live')
  const [selection, setSelection] = useState('')
  const live = useLogRows(
    view === 'live' ? '/logs?limit=400&level=debug&area=' + encodeURIComponent(area) : '',
    'entries',
    auto,
  )
  const directory = useLogRows(view === 'files' ? '/logs/files' : '', 'files')
  const files = directory.rows || []
  const file = files.some((f) => f.name === selection) ? selection : files[0]?.name || ''
  const tail = useLogRows(
    view === 'files' && file ? '/logs/tail?name=' + encodeURIComponent(file) : '',
    'lines',
  )
  const tasks = useLogRows(view === 'tasks' ? '/logs/tasks' : '', 'tasks', true)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [asking, setAsking] = useState(false)
  const items = live.rows
  const lines = tail.rows
  const failure = view === 'live' ? live : directory.error ? directory : tail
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
            { value: 'tasks', label: '后台任务' },
            { value: 'behavior', label: '行为查询' },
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
        {view === 'live' && (
          <>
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
          </>
        )}
      </div>
      {failure.error && (
        <p role="alert">
          {'日志读取失败：' + failure.error}
          {failure.at && `（上次成功读取 ${failure.at}）`}
          <Btn onClick={failure.retry}>重试</Btn>
        </p>
      )}
      {view === 'tasks' ? (
        <div style={{ overflowX: 'auto' }}>
          {tasks.error ||
            (!tasks.rows ? (
              '加载中…'
            ) : !tasks.rows.length ? (
              '当前没有后台任务'
            ) : (
              <table className="ab-background-tasks">
                <thead>
                  <tr>
                    {[
                      '插件实例',
                      '任务',
                      '调度',
                      '下次执行',
                      '状态',
                      '上次结果',
                      '执行 / 失败',
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tasks.rows.map((t) => (
                    <tr key={t.id}>
                      <td>{t.owner}</td>
                      <td>{t.name}</td>
                      <td>{t.schedule}</td>
                      <td>{t.state === '等待' ? new Date(t.next).toLocaleString() : '—'}</td>
                      <td>{t.state}</td>
                      <td>{t.result || '—'}</td>
                      <td>
                        {t.runs} / {t.failures}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>
      ) : view === 'behavior' ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (asking || !question.trim()) return
            setAsking(true)
            try {
              const r = await post('/logs/behavior', { question })
              setAnswer(
                [
                  r.answer || r.message,
                  ...(r.lines || []).map((line, i) => i + 1 + '. ' + line),
                ].join('\n'),
              )
            } catch {
              setAnswer('查询失败，请稍后重试')
            } finally {
              setAsking(false)
            }
          }}
        >
          <p className="ab-muted">
            从最近 400 条日志中匹配线索，最多向当前模型发送 9 条脱敏片段。查询可能消耗 Token。
          </p>
          <div className="ab-flex">
            <input
              aria-label="行为查询"
              style={{ flex: 1, minWidth: 0 }}
              maxLength={240}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="例如，20:30 为什么跳过了群聊回复？"
            />
            <button type="submit" className="ab-btn" disabled={asking || !question.trim()}>
              {asking ? '分析中…' : '查询'}
            </button>
          </div>
          <div
            role="status"
            style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 16 }}
          >
            {answer}
          </div>
        </form>
      ) : view === 'files' ? (
        <div>
          <div className="ab-flex" style={{ marginBottom: 8 }}>
            <Select
              value={file}
              onChange={setSelection}
              width={260}
              options={files.map((f) => ({
                value: f.name,
                label: f.name + ' · ' + fmtBytes(f.size),
              }))}
            />
            <Btn
              small
              kind="ghost"
              onClick={() => {
                directory.retry()
                if (file) tail.retry()
              }}
            >
              刷新
            </Btn>
          </div>
          {lines == null && failure.error ? null : !directory.rows || (file && !lines) ? (
            <Empty icon="⏳" text="加载中…" />
          ) : !file || !lines?.length ? (
            <Empty text={file ? '日志文件为空' : '没有日志文件'} />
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
      ) : failure.error && !visible?.length ? null : items == null ? (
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
