import * as React from 'react'
import { get } from '../../../../client/core/api/api.ts'
import { BoundField, Btn, Card, Row, Switch } from '../../../../client/core/ui/ui.ts'
import { RemoteSessions } from './RemoteBrowser.tsx'
import styles from './panel.css'

interface Settings {
  executablePath: string
  idleMinutes: number
  useDshSidebar: boolean
  enableSearchTools?: boolean
}
type Draft = { browser: Omit<Settings, 'idleMinutes'> & { idleMinutes: number | '' } }

interface PanelProps {
  draft: Draft
  setDraft: (draft: Draft) => void
  st: {
    config: { browser?: Settings }
    modules?: { id: string; running?: string; serviceState?: string }[]
  }
}

interface Detection {
  found?: boolean
  message?: string
  path?: string
  candidates?: { path: string; source: string }[]
}

export function BrowserPanel({ draft, setDraft, st }: PanelProps) {
  const plugin = st.modules?.find((module) => module.id === 'browser')
  const [result, setResult] = React.useState<Detection | null>(null)
  const [scan, setScan] = React.useState(0)

  React.useEffect(() => {
    let active = true
    setResult(null)
    get('/panel/browser' + (scan ? '?refresh=1' : '')).then((status) => {
      if (active) setResult(status)
    })
    return () => {
      active = false
    }
  }, [plugin?.running, plugin?.serviceState, st.config.browser?.executablePath, scan])

  function update(patch: Partial<Draft['browser']>) {
    setDraft({ ...draft, browser: { ...draft.browser, ...patch } })
  }
  const alternatives = result?.candidates?.slice(1) ?? []
  const status = !result
    ? '正在检测…'
    : result.found
      ? '已找到浏览器'
      : result.message || '未找到浏览器'

  return (
    <div className="ab-grid ab-browser-panel">
      <style>{styles}</style>
      {!!plugin?.running && <RemoteSessions />}
      <Card title="浏览器配置引导">
        <ol className="ab-tool-guide">
          <li>
            <strong>检测本机浏览器</strong>
            <div role="status">{status}</div>
            {result?.path && <code className="ab-code">{result.path}</code>}
          </li>
          <li>
            <strong>选择浏览器</strong>
            <p>默认自动寻找本机 Chrome 或 Edge。也可以安装浏览器，或在下方指定程序路径。</p>
            <div className="browser-downloads">
              <a
                className="ab-btn"
                href="https://www.google.com/chrome/"
                target="_blank"
                rel="noreferrer"
              >
                下载 Chrome
              </a>
              <a
                className="ab-btn"
                href="https://www.microsoft.com/edge/download"
                target="_blank"
                rel="noreferrer"
              >
                下载 Edge
              </a>
            </div>
            <div className="browser-path">
              <label htmlFor="ab-browser-path">浏览器路径</label>
              <BoundField path="browser.executablePath" draft={draft} setDraft={setDraft}>
                <input
                  id="ab-browser-path"
                  type="text"
                  className="ab-input wide"
                  placeholder="自动检测"
                  value={draft.browser.executablePath}
                  onChange={(e) => update({ executablePath: e.target.value })}
                />
              </BoundField>
            </div>
          </li>
          <li>
            <strong>确认配置</strong>
            <p>
              {plugin?.running
                ? '安装浏览器或保存路径后，重新查找可执行文件。页首的服务测试会实际验证浏览器能否启动。'
                : '启用后可检测本机浏览器。'}
            </p>
            {plugin?.running && (
              <Btn disabled={!result} onClick={() => setScan((count) => count + 1)}>
                重新查找可执行文件
              </Btn>
            )}
          </li>
        </ol>
      </Card>

      <Card title="运行设置">
        <Row
          label="启用搜索引擎工具（必应 / 谷歌 / 萌娘百科）"
          hint="开启后向模型提供 aura-tool-browser_search_bing、aura-tool-browser_search_google 与 aura-tool-browser_search_moegirl；关闭后仅保留基础浏览器操作工具。"
        >
          <BoundField path="browser.enableSearchTools" draft={draft} setDraft={setDraft}>
            <Switch
              label="启用搜索引擎工具"
              on={draft.browser.enableSearchTools !== false}
              onChange={(enableSearchTools) => update({ enableSearchTools })}
            />
          </BoundField>
        </Row>
        <Row
          label={<label htmlFor="ab-browser-idle">闲置页面回收（分钟）</label>}
          hint="插件打开的页面在此期间没有导航或操作时会自动关闭。"
        >
          <BoundField path="browser.idleMinutes" draft={draft} setDraft={setDraft}>
            <input
              id="ab-browser-idle"
              type="number"
              className="ab-input sm"
              min={1}
              max={1440}
              value={draft.browser.idleMinutes}
              onChange={(e) =>
                update({ idleMinutes: e.target.value === '' ? '' : e.target.valueAsNumber })
              }
            />
          </BoundField>
        </Row>
        {alternatives.length > 0 && (
          <Row label="其他候选">
            <ul className="browser-candidates">
              {alternatives.map((item) => (
                <li key={item.path}>
                  {item.path}（{item.source}）
                </li>
              ))}
            </ul>
          </Row>
        )}
      </Card>

      <Card
        title="使用 DSH 侧边浏览器（不推荐）"
        desc="改用 DSH 的共享侧边浏览器。它的登录资料和你电脑上的浏览器不共享，各平台都要在里面重新登录；一般保持关闭即可。"
        right={
          <BoundField path="browser.useDshSidebar" draft={draft} setDraft={setDraft}>
            <Switch
              label="使用 DSH 侧边浏览器"
              on={draft.browser.useDshSidebar}
              onChange={(useDshSidebar) => update({ useDshSidebar })}
            />
          </BoundField>
        }
      />
    </div>
  )
}
