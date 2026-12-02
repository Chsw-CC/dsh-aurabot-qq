import React, { useEffect, useState } from '../../core/ui/react.ts'
import { post } from '../../core/api/api.ts'
import { Btn } from '../../core/ui/ui.ts'

interface ScanState {
  phase: 'starting' | 'waiting' | 'authorized' | 'failed' | 'expired'
  instance?: string
  ticket?: string
  image?: string
  appId?: string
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
  return { state, retry() { setState(initial); refresh(n => n + 1) } }
}

export function QQScan({ state, retry, provider = 'QQ' }: { provider?: string; state: ScanState; retry: () => void }) {
  const descriptions = {
    starting: '正在获取' + provider + '二维码…',
    waiting: '请用手机端' + provider + '扫描二维码，并确认授权。',
    authorized: '已授权机器人 ' + (state.appId || ''),
    expired: '二维码已过期，请重新获取。',
    failed: state.message || '获取授权失败，请重新扫码。',
  }
  return <div className="ab-qq-scan">
    {state.image && <img width="240" height="240" alt={provider + ' 授权二维码'} src={state.image} />}
    <p role="status">{descriptions[state.phase]}</p>
    {(state.phase === 'failed' || state.phase === 'expired') && <Btn small onClick={retry}>重新获取二维码</Btn>}
  </div>
}
