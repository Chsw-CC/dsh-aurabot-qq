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

interface NotRainMeowProcess {
  pid: number
  name: string
  path: string
  injected: boolean
  connected: boolean
  loggedIn: boolean
  uin: string
  nickname: string
  avatarUrl?: string
  status: string
  error: string
}

interface NotRainMeowConflict {
  kind: 'pmhq' | 'snowluma'
  name: string
  pid: number
  detail: string
}

interface NotRainMeowStatus {
  phase: 'idle' | 'downloading' | 'extracting' | 'starting' | 'ready' | 'cancelled' | 'failed'
  stage: string
  progress: number
  downloadedBytes: number
  totalBytes: number
  version: string
  error: string
  webuiUrl: string
  webuiToken?: string
  qqDetected: boolean
  processes: NotRainMeowProcess[]
  conflicts?: NotRainMeowConflict[]
  env?: {
    ok: boolean
    installed: boolean
    running: boolean
    message: string
    checks: Array<{
      id: string
      label: string
      ok: boolean
      detail: string
      fatal: boolean
    }>
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB'
  return bytes + ' B'
}

export function NotRainMeowSetup({
  requestId,
  connectedInstance,
  onConnected,
  onCancelled,
  onFallbackManual,
}: {
  requestId: string
  connectedInstance: string
  onConnected: (info: { instance: string; uin: string; nickname: string }) => void
  onCancelled: () => void
  onFallbackManual: () => void
}) {
  const [status, setStatus] = useState(null as NotRainMeowStatus | null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [injectingPid, setInjectingPid] = useState(0)
  const startedRef = useRef(false)
  const connectedRef = useRef(Boolean(connectedInstance))
  const injectingRef = useRef(false)

  useEffect(() => {
    connectedRef.current = Boolean(connectedInstance)
    if (connectedInstance) setError('')
  }, [connectedInstance])

  const startInit = async () => {
    setError('')
    const res = await post('/panel/qq-notrainmeow/init', {})
    if (!res.ok) {
      setError(String(res.message || '初始化内置协议端失败'))
      return
    }
    setStatus(res.status)
  }

  const polling = useRef(false)
  const pollStatus = async () => {
    if (connectedRef.current) return
    if (polling.current) return
    polling.current = true
    const res = await get('/panel/qq-notrainmeow/status').finally(() => {
      polling.current = false
    })
    if (connectedRef.current) return
    if (!res.ok) {
      setError(String(res.message || '读取内置协议端状态失败'))
      return
    }
    setStatus(res.status)
  }

  const refreshProcesses = async (silent = false) => {
    if (connectedRef.current || injectingRef.current) return
    setRefreshing(true)
    if (!silent) setError('')
    try {
      const res = await post('/panel/qq-notrainmeow/processes', {})
      if (connectedRef.current || injectingRef.current) return
      if (!res.ok) {
        if (!silent) setError(String(res.message || '刷新 QQ 进程列表失败'))
      } else {
        setStatus(res.status)
      }
    } finally {
      setRefreshing(false)
    }
  }

  const cancelInit = async () => {
    await post('/panel/qq-notrainmeow/cancel', {})
    onCancelled()
  }

  const inject = async (pid: number) => {
    setInjectingPid(pid)
    injectingRef.current = true
    setError('')
    try {
      const res = await post('/panel/qq-notrainmeow/inject', {
        pid,
        requestId,
      })
      if (res.status) setStatus(res.status)
      if (!res.ok) {
        setError(String(res.message || '注入 QQ 进程失败'))
        return
      }
      connectedRef.current = true
      setError('')
      onConnected({
        instance: String(res.instance || ''),
        uin: String(res.uin || ''),
        nickname: String(res.nickname || ''),
      })
    } finally {
      injectingRef.current = false
      setInjectingPid(0)
    }
  }

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    void startInit()
  }, [])

  useEffect(() => {
    const phase = status?.phase
    if (phase === 'downloading' || phase === 'extracting' || phase === 'starting') {
      const timer = setInterval(() => void pollStatus(), 1000)
      return () => clearInterval(timer)
    }
    if (phase === 'ready' && !connectedInstance && injectingPid === 0) {
      const timer = setInterval(() => void refreshProcesses(true), 4000)
      return () => clearInterval(timer)
    }
  }, [status?.phase, connectedInstance, injectingPid])

  const phase = status?.phase || 'downloading'
  const initializing = phase === 'downloading' || phase === 'extracting' || phase === 'starting'
  const unmetChecks = (status?.env?.checks || []).filter((item) => !item.ok && item.fatal)
  const processes = status?.processes || []
  const conflicts = status?.conflicts || []

  if (connectedInstance) {
    return (
      <div className="ab-nrm-box">
        <div className="ab-note">
          已注入并接入本机 QQ，下方正在同步机器人连接状态，可点击「下一步」继续。
        </div>
      </div>
    )
  }

  return (
    <div className="ab-nrm-box">
      {error && (
        <p role="alert" className="ab-note err">
          {error}
        </p>
      )}
      {conflicts.length > 0 && (
        <div role="alert" className="ab-note err">
          检测到冲突进程：{conflicts.map((item) => `${item.name}（PID ${item.pid}）`).join('、')}
          。请先退出冲突程序并重启 QQ，或改用手动 OneBot V11。
        </div>
      )}
      {unmetChecks.length > 0 && (
        <ul className="ab-nrm-checks">
          {unmetChecks.map((item) => (
            <li key={item.id}>
              <span className="ab-nrm-badge is-warn">不支持</span>
              <b>{item.label}</b>
              <span>{item.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {initializing && (
        <div className="ab-nrm-progress">
          <div className="ab-nrm-bar">
            <i
              style={{
                width: `${Math.max(6, Math.min(100, status?.progress || 8))}%`,
              }}
            />
          </div>
          <p role="status" className="ab-muted">
            {status?.stage || '正在初始化内置协议端环境…'}
            {status?.downloadedBytes
              ? `（${formatBytes(status.downloadedBytes)}${status.totalBytes ? ' / ' + formatBytes(status.totalBytes) : ''}）`
              : ''}
          </p>
          <div className="ab-nrm-actions">
            <Btn small onClick={() => void cancelInit()}>
              取消初始化
            </Btn>
          </div>
        </div>
      )}
      {phase === 'failed' && (
        <div className="ab-nrm-progress">
          <p role="alert" className="ab-note err">
            {status?.error || '内置协议端初始化失败'}
          </p>
          <div className="ab-nrm-actions">
            <Btn small kind="primary" onClick={() => void startInit()}>
              重试初始化
            </Btn>
            <Btn small onClick={onFallbackManual}>
              改用手动连接
            </Btn>
          </div>
        </div>
      )}
      {phase === 'ready' && (
        <div className="ab-nrm-ready">
          <div className="ab-nrm-head">
            <div>
              <b>选择要接入的 QQ 进程</b>
              {status?.version ? <small className="ab-muted"> · {status.version}</small> : null}
            </div>
            <div className="ab-nrm-actions">
              <Btn small disabled={refreshing} onClick={() => void refreshProcesses()}>
                {refreshing ? '刷新中…' : '刷新进程'}
              </Btn>
              {status?.webuiUrl ? (
                <a
                  className="ab-guide-option-link"
                  href={status.webuiUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="自动携带访问令牌打开协议端 WebUI"
                >
                  打开 WebUI ↗
                </a>
              ) : null}
            </div>
          </div>
          {processes.length === 0 ? (
            <div className="ab-note">
              未检测到 QQ 进程，请先手动打开并登录本机 QQ 客户端，再点击「刷新进程」。
            </div>
          ) : (
            <div className="ab-nrm-list">
              {processes.map((proc) => {
                const busy = injectingPid === proc.pid
                const title = proc.nickname
                  ? `${proc.nickname}${proc.uin ? `（${proc.uin}）` : ''}`
                  : proc.uin
                    ? `QQ ${proc.uin}`
                    : `${proc.name || 'QQ'} · PID ${proc.pid}`
                const avatar =
                  proc.avatarUrl ||
                  (proc.uin && /^\d+$/.test(proc.uin)
                    ? `https://q1.qlogo.cn/g?b=qq&nk=${encodeURIComponent(proc.uin)}&s=100`
                    : '')
                const initialChar = String(Array.from(proc.nickname || proc.uin || 'Q')[0] || 'Q')
                return (
                  <button
                    key={proc.pid}
                    type="button"
                    className="ab-nrm-proc"
                    disabled={injectingPid !== 0}
                    onClick={() => void inject(proc.pid)}
                  >
                    <div className="ab-nrm-proc-left">
                      <span className="ab-nrm-proc-avatar" aria-hidden="true">
                        <b>{initialChar}</b>
                        {avatar ? (
                          <img
                            key={avatar}
                            src={avatar}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.hidden = true
                            }}
                          />
                        ) : null}
                      </span>
                      <div className="ab-nrm-proc-main">
                        <b>{title}</b>
                        <small className="ab-muted">
                          PID {proc.pid}
                          {proc.uin && proc.nickname ? ` · QQ ${proc.uin}` : ''}
                          {proc.injected ? ' · 已注入' : ' · 待注入'}
                          {proc.loggedIn ? ' · 已登录' : proc.uin ? ' · 已识别账号' : ''}
                        </small>
                      </div>
                    </div>
                    <span className="ab-nrm-badge">
                      {busy ? '正在注入…' : proc.injected ? '接入此账号' : '注入并接入'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          <div className="ab-nrm-actions">
            <Btn small kind="ghost" onClick={onFallbackManual}>
              改用手动连接已有 OneBot V11
            </Btn>
          </div>
        </div>
      )}
    </div>
  )
}
