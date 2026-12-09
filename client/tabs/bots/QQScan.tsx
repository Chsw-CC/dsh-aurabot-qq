import React, { useEffect, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn } from '../../core/ui/ui.ts'

interface ScanState {
  phase: 'starting' | 'waiting' | 'scanned' | 'authorized' | 'failed' | 'expired'
  instance?: string
  ticket?: string
  image?: string
  appId?: string
  nickname?: string
  message?: string
}

const initial: ScanState = { phase: 'starting' }

export function useQQScan(enabled: boolean, requestId: string, path = '/panel/qq-official/scan') {
  const [state, setState] = useState(initial)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    setState(initial)
    if (!enabled) return
    let closed = false
    let ticket = ''
    let timer: ReturnType<typeof setTimeout>
    const cancel = () => post(path, { action: 'cancel', ticket })
    async function poll() {
      const result = await post(path, { action: 'status', ticket })
      if (closed) return
      if (!result.ok) return setState({ phase: 'failed', message: result.message })
      setState({ ...result, ticket })
      if (!result.instance && result.phase !== 'expired' && result.phase !== 'failed') {
        timer = setTimeout(poll, 1200)
      }
    }
    async function start() {
      const result = await post(path, { action: 'start', requestId })
      if (!result.ok) {
        if (!closed) setState({ phase: 'failed', message: result.message })
        return
      }
      ticket = result.ticket
      if (closed) await cancel()
      else await poll()
    }
    void start()
    return () => {
      closed = true
      clearTimeout(timer)
      if (ticket) void cancel()
    }
  }, [enabled, requestId, revision, path])
  return {
    state,
    retry() {
      setState(initial)
      refresh((n) => n + 1)
    },
  }
}

export function QQScan({
  state,
  retry,
  provider = 'QQ',
}: {
  provider?: string
  state: ScanState
  retry: () => void
}) {
  const descriptions = {
    starting: state.message || '正在获取' + provider + '二维码…',
    waiting: state.message || '请用手机端' + provider + '扫描二维码，并确认授权。',
    scanned: state.message || '已扫码，请在手机端确认登录。',
    authorized: state.message || '已授权机器人 ' + (state.appId || ''),
    expired: '二维码已过期，请重新获取。',
    failed: state.message || '获取授权失败，请重新扫码。',
  }
  return (
    <div className="ab-qq-scan">
      {state.image && (
        <img width="240" height="240" alt={provider + ' 授权二维码'} src={state.image} />
      )}
      <p role="status">{descriptions[state.phase]}</p>
      {(state.phase === 'failed' || state.phase === 'expired') && (
        <Btn small onClick={retry}>
          重新获取二维码
        </Btn>
      )}
    </div>
  )
}

interface NapukettoEnvData {
  env?: {
    ok: boolean
    readyToScan: boolean
    runtimeInstalled: boolean
    message: string
    checks: Array<{ id: string; label: string; ok: boolean; detail: string; fatal: boolean }>
  }
  install?: {
    status: 'idle' | 'installing' | 'installed' | 'failed'
    stage: string
    progress: number
    error: string
  }
}

export function useNapukettoEnv(enabled: boolean) {
  const [data, setData] = useState(null as NapukettoEnvData | null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = async () => {
    setLoading(true)
    try {
      const res = await get('/panel/qq-napuketto/env')
      if (!res.ok) {
        setError(String(res.message || '读取 Napuketto 环境状态失败'))
      } else {
        setError('')
        setData({ env: res.env, install: res.install })
      }
    } finally {
      setLoading(false)
    }
  }

  const startInstall = async () => {
    setError('')
    const res = await post('/panel/qq-napuketto/install', {})
    if (!res.ok) {
      setError(String(res.message || '启动按需安装失败'))
      return
    }
    setData({ env: res.env, install: res.install })
  }

  useEffect(() => {
    if (!enabled) return
    void refresh()
  }, [enabled])

  useEffect(() => {
    if (!enabled || data?.install?.status !== 'installing') return
    const timer = setInterval(() => {
      void refresh()
    }, 1500)
    return () => clearInterval(timer)
  }, [enabled, data?.install?.status])

  return { data, loading, error, refresh, startInstall }
}

export function NapukettoScan({
  envState,
  scanState,
  retryScan,
  onFallbackExternal,
}: {
  envState: ReturnType<typeof useNapukettoEnv>
  scanState: ScanState
  retryScan: () => void
  onFallbackExternal: () => void
}) {
  const env = envState.data?.env
  const install = envState.data?.install
  const installing = install?.status === 'installing'
  const readyToScan = Boolean(env?.readyToScan)

  return (
    <div className="ab-napuketto-box">
      <div className="ab-napuketto-head">
        <strong>内置扫码登录（Napuketto 实验性）</strong>
        <Btn small onClick={onFallbackExternal}>
          改用外置 OneBot V11（推荐）
        </Btn>
      </div>
      <p className="ab-muted">
        无需单独部署 NapCat / LLOneBot；运行组件按需安装到数据目录，不影响标准 OneBot V11 稳定模式。
      </p>
      {envState.error && <p className="ab-note err">{envState.error}</p>}
      {env?.checks && (
        <ul className="ab-napuketto-checks">
          {env.checks.map((item) => (
            <li key={item.id} data-ok={item.ok ? '1' : '0'}>
              <span className="ab-napuketto-check-badge">
                {item.ok ? '通过' : item.fatal ? '阻断' : '待准备'}
              </span>
              <b>{item.label}</b>
              <span>{item.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {env && !env.ok && (
        <div className="ab-napuketto-fallback">
          <p className="ab-note err">{env.message}</p>
          <Btn small kind="primary" onClick={onFallbackExternal}>
            一键切换到标准 OneBot V11
          </Btn>
        </div>
      )}
      {env && env.ok && !readyToScan && (
        <div className="ab-napuketto-install">
          {installing ? (
            <>
              <div className="ab-napuketto-bar">
                <i style={{ width: `${Math.max(8, Math.min(100, install?.progress || 10))}%` }} />
              </div>
              <p role="status" className="ab-muted">
                {install?.stage || '正在安装 Napuketto 运行组件…'}（{install?.progress || 10}%）
              </p>
            </>
          ) : (
            <>
              {install?.status === 'failed' && (
                <p className="ab-note err">{install.error || '安装失败'}</p>
              )}
              <div className="ab-napuketto-actions">
                <Btn kind="primary" small onClick={() => void envState.startInstall()}>
                  {install?.status === 'failed'
                    ? '重新安装运行组件'
                    : '按需安装 Napuketto 运行组件'}
                </Btn>
                <Btn small onClick={() => void envState.refresh()} disabled={envState.loading}>
                  重新检测环境
                </Btn>
              </div>
            </>
          )}
        </div>
      )}
      {readyToScan && (
        <>
          <QQScan provider="QQ" state={scanState} retry={retryScan} />
          {(scanState.phase === 'failed' || scanState.phase === 'expired') && (
            <div className="ab-napuketto-actions">
              <Btn small onClick={onFallbackExternal}>
                改用外置 OneBot V11 稳定模式
              </Btn>
            </div>
          )}
        </>
      )}
    </div>
  )
}
