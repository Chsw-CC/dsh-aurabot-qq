import { PasswordInput } from '../../../../client/core/ui/PasswordInput.tsx'
import * as React from 'react'
import { Btn, Card } from '../../../../client/core/ui/ui.ts'
import { proxyAddress } from '../proxy-address.ts'
import { effectiveRule, type ProxyRule } from '../rules.ts'
import styles from './panel.css'

interface RowProps {
  row: ProxyRule
  active?: ProxyRule
  name: string
  change: (patch: Partial<ProxyRule>) => void
  remove: () => void
}

function RuleRow({ row, active, name, change, remove }: RowProps) {
  const enabled = active != null && active.enabled !== false
  const saved = active?.proxy || row.proxy || ''
  const [address, setAddress] = React.useState(saved)
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    setAddress(saved)
    setError('')
  }, [saved])
  function applyAddress(turnOn = enabled) {
    try {
      if (turnOn || address.trim()) proxyAddress(address)
      setError('')
      change({ proxy: address.trim(), enabled: turnOn, inherit: false })
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <div className="ab-http-rule">
      <div>
        <strong>{name}</strong>
        <code>{row.plugin}</code>
      </div>
      <div>
        <PasswordInput
          className="ab-input"
          aria-label={row.plugin + ' 代理地址'}
          conceal={address.includes('@')}
          placeholder="socks5://127.0.0.1:7891"
          value={address}
          spellCheck={false}
          onValue={(v) => {
            setAddress(v || '')
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              applyAddress()
            }
          }}
        />
        {address !== saved && (
          <Btn small onClick={() => applyAddress()}>
            应用地址
          </Btn>
        )}
        {error && <small role="alert">{error}</small>}
      </div>
      <div className="ab-http-actions">
        <Btn small disabled={enabled} onClick={() => applyAddress(true)}>
          {enabled ? '已开启' : '开启'}
        </Btn>
        <Btn
          small
          disabled={!enabled}
          onClick={() => change({ enabled: false, inherit: false, proxy: saved })}
        >
          {enabled ? '关闭' : '已关闭'}
        </Btn>
        <Btn small onClick={remove}>
          删除
        </Btn>
      </div>
    </div>
  )
}

export function HttpRulesPanel({
  rules,
  modules,
  onChange,
}: {
  rules: ProxyRule[]
  modules: { id: string; name: string }[]
  onChange: (next: ProxyRule[]) => void
}) {
  const unique = rules.filter(
    (row, i) => rules.findIndex((item) => item.plugin === row.plugin) === i,
  )
  return (
    <Card title="调用实例代理" desc="插件首次发出请求后会出现在这里。修改后点击「保存设置」生效。">
      <style>{styles}</style>
      <p className="ab-desc">
        支持 HTTP(S)、SOCKS4/4a、SOCKS5/5h 和 Clash Meta
        混合端口。关闭会保留地址，删除后再次调用会重新登记。
      </p>
      {unique.length ? (
        unique.map((row) => {
          const moduleId =
            row.moduleId ||
            modules.find((m) => row.plugin === m.id || row.plugin.startsWith(m.id + '@'))?.id ||
            row.plugin
          return (
            <RuleRow
              key={row.plugin}
              row={row}
              name={row.name || modules.find((m) => m.id === moduleId)?.name || moduleId}
              active={effectiveRule(unique, moduleId, row.plugin)}
              change={(patch) =>
                onChange(unique.map((item) => (item === row ? { ...row, ...patch } : item)))
              }
              remove={() => onChange(unique.filter((item) => item !== row))}
            />
          )
        })
      ) : (
        <p className="ab-desc" role="status">
          还没有插件实例调用 HTTP 服务。
        </p>
      )}
    </Card>
  )
}
