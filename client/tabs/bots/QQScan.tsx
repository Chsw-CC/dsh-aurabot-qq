import React, { useEffect, useRef, useState } from '../../core/ui/react.ts'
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

export function useQQScan(
  enabled: boolean,
  requestId: string,
  path = '/panel/qq-official/scan',
  opts?: { keepAlive?: boolean },
) {
  const keepAlive = Boolean(opts?.keepAlive)
  const [state, setState] = useState(initial)
  const [revision, refresh] = useState(0)
  const ticketRef = useRef('')
  const forceRef = useRef(false)

  useEffect(() => {
    if (!keepAlive && ticketRef.current) {
      const stale = ticketRef.current
      ticketRef.current = ''
      setState(initial)
      void post(path, { action: 'cancel', ticket: stale })
    }
    return () => {
      if (ticketRef.current) {
        const stale = ticketRef.current
        ticketRef.current = ''
        void post(path, { action: 'cancel', ticket: stale })
      }
    }
  }, [keepAlive, requestId, path])

  useEffect(() => {
    if (!enabled) {
      if (!keepAlive) setState(initial)
      return
    }
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    const cancel = (ticket: string) => post(path, { action: 'cancel', ticket })
    async function poll(ticket: string) {
      const result = await post(path, { action: 'status', ticket })
      if (closed) return
      if (!result.ok) return setState({ phase: 'failed', message: result.message })
      setState({ ...result, ticket })
      if (result.phase === 'expired' || result.phase === 'failed') {
        if (ticketRef.current === ticket) ticketRef.current = ''
        return
      }
      if (!result.instance) {
        timer = setTimeout(() => void poll(ticket), 1200)
      }
    }
    async function start() {
      const force = forceRef.current
      forceRef.current = false
      if (keepAlive && !force && ticketRef.current) {
        await poll(ticketRef.current)
        return
      }
      setState(initial)
      const result = await post(path, {
        action: 'start',
        requestId,
        ...(force ? { force: true } : {}),
      })
      if (!result.ok) {
        if (!closed) setState({ phase: 'failed', message: result.message })
        return
      }
      const ticket = String(result.ticket || '')
      ticketRef.current = ticket
      if (closed) {
        if (!keepAlive && ticket) {
          ticketRef.current = ''
          await cancel(ticket)
        }
      } else {
        await poll(ticket)
      }
    }
    void start()
    return () => {
      closed = true
      clearTimeout(timer)
      if (!keepAlive && ticketRef.current) {
        const stale = ticketRef.current
        ticketRef.current = ''
        void cancel(stale)
      }
    }
  }, [enabled, keepAlive, requestId, revision, path])
  return {
    state,
    retry() {
      forceRef.current = true
      ticketRef.current = ''
      setState(initial)
      refresh((n) => n + 1)
    },
  }
}

export function QQScan({
  state,
  retry,
  provider = 'QQ',
  startingText,
}: {
  provider?: string
  state: ScanState
  retry: () => void
  startingText?: string
}) {
  const descriptions = {
    starting: state.message || startingText || '正在获取' + provider + '二维码…',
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
  const unmetChecks = (env?.checks || []).filter(
    (item) => !item.ok && (item.id !== 'qqnt' || !readyToScan),
  )

  return (
    <div className="ab-napuketto-box">
      {envState.error && <p className="ab-note err">{envState.error}</p>}
      {!env && !envState.error && (
        <div className="ab-qq-scan">
          <p role="status">正在准备环境...</p>
        </div>
      )}
      {unmetChecks.length > 0 && (
        <ul className="ab-napuketto-checks">
          {unmetChecks.map((item) => (
            <li key={item.id} data-ok="0">
              <span className="ab-napuketto-check-badge">{item.fatal ? '不支持' : '待准备'}</span>
              <b>{item.label}</b>
              <span>{item.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {env && !env.ok && (
        <div className="ab-napuketto-fallback">
          <Btn small kind="primary" onClick={onFallbackExternal}>
            切换到已有 OneBot V11 服务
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
                {install?.stage || '正在准备环境...'}（{install?.progress || 10}%）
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
                    : '按需安装内置 OneBot 运行组件'}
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
          <QQScan
            provider="QQ"
            state={scanState}
            retry={retryScan}
            startingText="正在准备环境..."
          />
          {(scanState.phase === 'failed' || scanState.phase === 'expired') && (
            <div className="ab-napuketto-actions">
              <Btn small onClick={onFallbackExternal}>
                改用已有 OneBot V11 服务
              </Btn>
            </div>
          )}
        </>
      )}
    </div>
  )
}
