import React from '../../core/ui/react.ts'
import { useState, useEffect } from '../../core/ui/react.ts'
import { get } from '../../core/api/api.ts'
import { pluginTab } from '../../core/nav.ts'
import { Btn, Card } from '../../core/ui/ui.ts'

function CommandList({ st, go }) {
  const [list, setList] = useState(null)
  const [failed, setFailed] = useState(false)
  const revision = JSON.stringify(
    (st.modules || []).map((m) => [m.id, m.commands, m.instances?.map((i) => i.commands)]),
  )
  useEffect(() => {
    let live = true
    setFailed(false)
    get('/commands')
      .then((r) => {
        if (!Array.isArray(r.list)) throw new Error('命令列表无效')
        if (live) setList(r.list)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [revision])
  return (
    <Card
      title="聊天命令"
      desc="主人可以在任一平台的私聊或白名单群使用命令。其他人获授权后可在自己的私聊使用对应命令。"
    >
      {failed || !list?.length ? (
        <p className="ab-muted" role="status">
          {failed
            ? '读取聊天命令失败，请重新打开此标签。'
            : list
              ? '当前没有已注册的聊天命令。'
              : '正在加载命令…'}
        </p>
      ) : (
        <table className="ab-table ab-command-list">
          <tbody>
            {list.map((c) => (
              <tr key={c.name}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <Btn small onClick={() => go(pluginTab(c.module))}>
                    {'/' + c.name}
                  </Btn>
                  {c.aliases.length ? (
                    <div className="ab-muted ab-small">
                      {c.aliases.map((a) => '/' + a).join(' ')}
                    </div>
                  ) : null}
                </td>
                <td>{c.description}</td>
                <td>
                  <Btn small onClick={() => go(pluginTab(c.module))}>
                    {(st.modules || []).find((m) => m.id === c.module)?.name || c.module}
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

export { CommandList }
