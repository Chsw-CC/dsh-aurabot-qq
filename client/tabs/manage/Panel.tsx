import React from '../../core/ui/react.ts'
import { CommandList } from '../chat/access.ts'
import { pluginSettingsTab } from '../../core/nav.ts'
import { useState, useEffect } from '../../core/ui/react.ts'
import { get } from '../../core/api/api.ts'
import { Btn, Card, cx, usePersisted } from '../../core/ui/ui.ts'
import styles from './panel.css'
const manageTabs = [
  { id: 'commands', label: '聊天命令' },
  { id: 'tools', label: 'AI 工具' },
]

function Manage(props) {
  const [view, setView] = usePersisted('manageTab', 'commands')
  function onTabKey(event, index) {
    const count = manageTabs.length
    const keys = {
      ArrowLeft: (index + count - 1) % count,
      ArrowRight: (index + 1) % count,
      Home: 0,
      End: count - 1,
    }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    const next = keys[event.key]
    setView(manageTabs[next].id)
    event.currentTarget.parentElement.children[next].focus()
  }
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      <div className="ab-flex">
        <div className="ab-seg" role="tablist" aria-label="管理功能">
          {manageTabs.map(({ id, label }, index) => (
            <button
              key={id}
              id={'ab-manage-' + id}
              type="button"
              role="tab"
              aria-selected={id === view}
              aria-controls="ab-manage-panel"
              tabIndex={id === view ? 0 : -1}
              className={cx(id === view && 'on')}
              onClick={() => setView(id)}
              onKeyDown={(event) => onTabKey(event, index)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div id="ab-manage-panel" role="tabpanel" aria-labelledby={'ab-manage-' + view}>
        {view === 'commands' ? (
          <CommandList st={props.st} go={props.go} />
        ) : (
          <ManageTools mods={props.st.modules || []} go={props.go} st={props.st} />
        )}
      </div>
    </div>
  )
}

export function ManageTools({ mods, st, go, origin = 'manage' }) {
  const [data, setData] = useState(null)
  const [filter, setFilter] = useState({ search: '', expanded: false })
  const { search = '', expanded = false } = filter
  const [refresh, setRefresh] = useState(0)
  const version = JSON.stringify(
    mods.map((m) => [
      m.id,
      m.enabled,
      m.tools,
      m.version,
      m.instances?.map((i) => [i.id, i.enabled, i.tools]),
    ]),
  )
  const query = search.trim().toLowerCase()
  const tools = (data?.tools || []).filter((t) =>
    [t.name, t.plugin, t.instance, t.description].some((v) => v?.toLowerCase().includes(query)),
  )
  const compact = origin === 'overview' && !expanded && tools.length > 5
  useEffect(() => {
    let active = true
    get('/modules/tool-catalog')
      .then((result) => {
        if (active) setData(result)
      })
      .catch(() => {
        if (active) setData({ ok: false, message: '工具列表读取失败，请重新打开此标签页。' })
      })
    return () => {
      active = false
    }
  }, [version, refresh])
  return (
    <Card
      title="AI 工具"
      right={
        <Btn small onClick={() => setRefresh((v) => v + 1)}>
          刷新
        </Btn>
      }
    >
      <style>{styles}</style>
      {data?.tools?.length > 0 && (
        <input
          className="ab-input ab-tool-search"
          type="search"
          placeholder="搜索工具名、插件或描述"
          aria-label="搜索 AI 工具"
          value={search}
          onChange={(e) => setFilter({ search: e.target.value, expanded: false })}
        />
      )}
      {!data ? (
        <p role="status">正在读取工具…</p>
      ) : data.ok === false ? (
        <p role="alert">{data.message}</p>
      ) : !data.tools?.length ? (
        <p className="ab-muted">当前没有插件向 AI 提供工具。</p>
      ) : !tools.length ? (
        <p className="ab-muted">没有匹配的工具。</p>
      ) : (
        (compact ? tools.slice(0, 5) : tools).map((tool) => (
          <div className="ab-tool-line" key={tool.instance + '/' + tool.name}>
            <details className="ab-tool-entry">
              <summary>
                <strong>{tool.name}</strong>
                <span className="ab-tool-description">
                  {tool.description || '此工具将在匹配会话中提供详细定义。'}
                </span>
              </summary>
              <small className="ab-muted">{'所属插件 · ' + tool.plugin}</small>
              <ToolParameters title="输入参数" schema={tool.input} />
              <ToolParameters title="输出参数" schema={tool.output} />
              <Btn
                small
                onClick={() =>
                  go(
                    tool.instance.includes('@')
                      ? 'ext:' + tool.instance
                      : pluginSettingsTab(
                          tool.moduleId,
                          mods.find((m) => m.id === tool.moduleId)?.kind,
                          st,
                        ),
                  )
                }
              >
                打开插件设置
              </Btn>
            </details>
            <Btn
              small
              title={'调试 ' + tool.name}
              onClick={() => go('tool-debug:' + origin + ':' + tool.instance + ':' + tool.name)}
            >
              调试
            </Btn>
          </div>
        ))
      )}
      {origin === 'overview' && tools.length > 5 && (
        <Btn kind="ghost" small onClick={() => setFilter({ search, expanded: !expanded })}>
          {expanded ? '收起列表' : '查看全部 ' + tools.length + ' 个工具'}
        </Btn>
      )}
    </Card>
  )
}

export function ToolParameters({ title, schema }) {
  const fields = Object.entries(schema?.properties || {})
  return (
    <section className="ab-tool-parameters">
      <strong>{title}</strong>
      {!schema ? (
        <p>尚未声明</p>
      ) : fields.length ? (
        <dl>
          {fields.map(([name, field]: [string, any]) => (
            <div key={name}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd>
                {[field.type, schema.required?.includes(name) && '必填', field.description]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>
          {schema.type === 'object'
            ? schema.additionalProperties === false
              ? '无参数'
              : '对象，字段随结果而定'
            : schema.type || '任意类型'}
        </p>
      )}
      {schema && (
        <details>
          <summary>查看完整结构</summary>
          <pre>{JSON.stringify(schema, null, 2)}</pre>
        </details>
      )}
    </section>
  )
}

export { Manage }
