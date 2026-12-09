import React from '../../core/ui/react.ts'
import { CommandList } from '../chat/access.ts'
import { pluginSettingsTab } from '../../core/nav.ts'
import { useState, useEffect } from '../../core/ui/react.ts'
import { get } from '../../core/api/api.ts'
import { Btn, Card, cx } from '../../core/ui/ui.ts'
import styles from './panel.css'
const manageTabs = [
  { id: 'commands', label: '聊天命令' },
  { id: 'tools', label: 'AI 工具' },
]

function Manage(props) {
  const [view, setView] = useState('commands')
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

function ManageTools({ mods, st, go }) {
  const [data, setData] = useState(null)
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
  }, [mods])
  return (
    <Card title="AI 工具">
      {!data ? (
        <p role="status">正在读取工具…</p>
      ) : data.ok === false ? (
        <p role="alert">{data.message}</p>
      ) : !data.tools?.length ? (
        <p className="ab-muted">当前没有插件向 AI 提供工具。</p>
      ) : (
        data.tools.map((tool) => (
          <details className="ab-tool-entry" key={tool.instance + '/' + tool.name}>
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
        ))
      )}
    </Card>
  )
}

function ToolParameters({ title, schema }) {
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
