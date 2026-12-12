import React from '../../core/ui/react.ts'
import { CommandList } from './Commands.tsx'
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
  const [view, setView] = usePersisted('manageTab', 'commands', props.initialManageTab)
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
          <CommandList st={props.st} go={props.go} onSelectCommand={props.onSelectCommand} />
        ) : (
          <ManageTools mods={props.st.modules || []} go={props.go} st={props.st} />
        )}
      </div>
    </div>
  )
}

const overviewToolLimit = 5

export function ManageTools({ mods, st, go, origin = 'manage' }) {
  const [data, setData] = useState(null)
  const [search, setSearch] = useState('')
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
  const catalog = data?.tools || []
  const tools = catalog.filter((t) =>
    [t.name, t.plugin, t.instance, t.description].some((v) => v?.toLowerCase().includes(query)),
  )
  const preview = origin === 'overview' && catalog.length > overviewToolLimit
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
          onChange={(e) => setSearch(e.target.value)}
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
        (preview ? tools.slice(0, overviewToolLimit) : tools).map((tool) => (
          <div className="ab-tool-line" key={tool.instance + '/' + tool.name}>
            <details className="ab-tool-entry">
              <summary>
                <strong title={tool.name}>{tool.name}</strong>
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
      {preview && (
        <Btn kind="ghost" small onClick={() => go('manage', 'ab-manage-tools')}>
          {'查看全部 ' + catalog.length + ' 个工具'}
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
        <details className="ab-tool-schema">
          <summary>
            查看完整结构
            <span>JSON</span>
          </summary>
          <pre tabIndex={0} aria-label={title + ' JSON'}>
            <code>{JSON.stringify(schema, null, 2)}</code>
          </pre>
        </details>
      )}
    </section>
  )
}

export { Manage }
