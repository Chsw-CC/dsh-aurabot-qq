import * as React from 'react'
import { Btn, Card } from '../../../../client/core/ui/ui.ts'
import css from './remote.css'

async function request(action: string, body: object = {}) {
  try {
    const res = await fetch('/aurabot/api/browser/interaction', {
      method: 'POST',
      cache: 'no-store',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...body }),
      signal: AbortSignal.timeout(8000),
    })
    if (res.status === 401 || res.status === 403)
      return { ok: false, message: '请重新登录 DSH 控制台。局域网访问请先完成 Pocket 验证。' }
    return await res.json()
  } catch {
    return { ok: false, message: '连接中断，请稍后重新连接' }
  }
}
const results = {
  completed: '验证通过，已交还页面',
  cancelled: '已取消操作',
  timeout: '验证已超时',
  closed: '验证页面已关闭',
}
type Props = { id: string; onClose: (message?: string) => void }
export function RemoteBrowser({ id, onClose }: Props) {
  const modal = React.useRef<HTMLDialogElement>(null)
  const screen = React.useRef<HTMLCanvasElement>(null)
  const stage = React.useRef<HTMLDivElement>(null)
  const action = React.useRef<(op: string, event?: object) => void>(() => {})
  const close = React.useRef(onClose)
  close.current = onClose
  const [info, setInfo] = React.useState<any>(null)
  const [error, setError] = React.useState('')
  const [ready, setReady] = React.useState(false)
  const [zoom, setZoom] = React.useState(1)
  const [pan, setPan] = React.useState(false)
  const panMode = React.useRef(false)
  panMode.current = pan
  const [keyboard, setKeyboard] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const [retry, setRetry] = React.useState(0)
  const [seconds, setSeconds] = React.useState(0)
  const [fit, setFit] = React.useState(0)
  const activePointer = React.useRef<number | null>(null)
  React.useEffect(() => {
    const dlg = modal.current,
      box = stage.current
    dlg.showModal()
    const fitScreen = () => {
      const canvas = screen.current
      if (canvas?.height)
        setFit(Math.min(box.clientWidth, (box.clientHeight * canvas.width) / canvas.height))
    }
    const resize = new ResizeObserver(fitScreen)
    resize.observe(box)
    let live = true,
      token = '',
      expires = 0,
      queue: any[] = [],
      sending = false,
      seq = 0
    setReady(false)
    setError('')
    setInfo(null)
    const release = () => {
      if (token) void request('release', { id, token })
      token = ''
    }
    function inspect(r: any) {
      if (!live) return false
      if (r.outcome) {
        live = false
        token = ''
        close.current(results[r.outcome])
        return false
      }
      if (!r.ok) {
        live = false
        setError(r.message || '连接失败')
        release()
        return false
      }
      if (r.expires) {
        expires = Date.now() + Math.max(0, r.expires - r.now)
        setSeconds(Math.ceil((expires - Date.now()) / 1000))
      }
      return true
    }
    async function flush() {
      if (sending) return
      sending = true
      while (live && queue.length) {
        const events = queue.splice(0, 24)
        inspect(await request('input', { id, token, events }))
      }
      sending = false
    }
    action.current = (op, event: any) => {
      if (!live || !token) return
      if (op !== 'input') {
        void request(op, { id, token }).then((r) => {
          if (inspect(r) && op === 'check') setNotice('仍在等待网站确认，请继续操作。')
        })
        return
      }
      if (event.type === 'move' && queue.at(-1)?.type === 'move') queue.pop()
      if (queue.length >= 96) {
        inspect({ ok: false, message: '连接过慢，请重新连接' })
        return
      }
      queue.push(event)
      void flush()
    }
    async function connect() {
      const r = await request('attach', { id })
      if (!live) {
        if (r.token) void request('release', { id, token: r.token })
        return
      }
      if (!inspect(r)) return
      token = r.token
      setInfo(r)
      while (live) {
        const frame = await request('frame', { id, token, seq })
        if (!inspect(frame)) break
        if (!frame.image) continue
        seq = frame.seq
        const img = new Image()
        img.src = 'data:image/jpeg;base64,' + frame.image
        await img.decode()
        if (!live) break
        const canvas = screen.current
        if (!canvas) break
        if (canvas.width !== img.width || canvas.height !== img.height) {
          canvas.width = img.width
          canvas.height = img.height
          fitScreen()
        }
        canvas.getContext('2d').drawImage(img, 0, 0)
        setReady(true)
      }
    }
    const timer = setInterval(
      () => setSeconds(Math.max(0, Math.ceil((expires - Date.now()) / 1000))),
      500,
    )
    const connectTimer = setTimeout(
      () => void connect().catch(() => inspect({ ok: false, message: '无法显示远程页面' })),
      0,
    )
    const wheel = (e: WheelEvent) => {
      if (panMode.current) return
      e.preventDefault()
      action.current('input', { type: 'wheel', ...point(e), delta: e.deltaY })
    }
    const canvas = screen.current
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      clearTimeout(connectTimer)
      live = false
      queue = []
      release()
      clearInterval(timer)
      resize.disconnect()
      canvas.removeEventListener('wheel', wheel)
      dlg.close()
    }
  }, [id, retry])
  React.useLayoutEffect(() => {
    const el = stage.current
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
  }, [fit, zoom])
  function point(e: { clientX: number; clientY: number }) {
    const rect = screen.current.getBoundingClientRect()
    const unit = (v: number) => Math.min(1, Math.max(0, v))
    return {
      x: unit((e.clientX - rect.left) / rect.width),
      y: unit((e.clientY - rect.top) / rect.height),
    }
  }
  function pointer(e: React.PointerEvent<HTMLCanvasElement>, type: string) {
    if (pan || !ready || !e.isPrimary) return
    if (type === 'down') setNotice('')
    if (type === 'down') {
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
      activePointer.current = e.pointerId
    } else if (activePointer.current !== e.pointerId) return
    if (type === 'up') activePointer.current = null
    action.current('input', { type, ...point(e) })
  }
  function key(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    if (e.key === 'Tab' && e.shiftKey) return
    const special = [
      'Tab',
      'Enter',
      'Backspace',
      'Delete',
      'ArrowLeft',
      'ArrowRight',
      'ArrowDown',
      'ArrowUp',
    ]
    if (special.includes(e.key)) {
      e.preventDefault()
      action.current('input', { type: 'key', key: e.key })
    } else if (e.key.length === 1 && e.target === screen.current) {
      e.preventDefault()
      action.current('input', { type: 'text', text: e.key })
    }
  }
  return (
    <dialog
      ref={modal}
      className="rb-window"
      aria-label="远程浏览器"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <style>{css}</style>
      <header>
        <div>
          <strong>{info?.title || '远程浏览器'}</strong>
          <small>{info?.origin || '仅向当前控制台共享此标签页'}</small>
        </div>
        {info && (
          <span className="rb-time">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </span>
        )}
        {document.fullscreenEnabled && (
          <button
            onClick={() =>
              void (
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : modal.current.requestFullscreen()
              ).catch(() => {})
            }
          >
            全屏
          </button>
        )}
        <button aria-label="收起窗口" onClick={() => onClose()}>
          ✕
        </button>
      </header>
      <div className="rb-view" ref={stage}>
        <canvas
          tabIndex={0}
          style={{
            width: fit * zoom || '100%',
            touchAction: pan ? 'auto' : 'none',
            visibility: ready && !error ? 'visible' : 'hidden',
          }}
          aria-label="远程页面"
          ref={screen}
          onKeyDown={key}
          onPointerDown={(e) => pointer(e, 'down')}
          onPointerMove={(e) => pointer(e, 'move')}
          onPointerUp={(e) => pointer(e, 'up')}
          onPointerCancel={(e) => pointer(e, 'up')}
        />
        {(!ready || error) && (
          <div className="rb-mask" role="status">
            {error || '正在连接原页面…'}
            {error && <button onClick={() => setRetry((n) => n + 1)}>重新连接</button>}
          </div>
        )}
      </div>
      {keyboard && (
        <input
          className="rb-input"
          autoFocus
          type="password"
          autoComplete="off"
          placeholder="先点网页输入框，再在此输入"
          onKeyDown={key}
          onBeforeInput={(e) => {
            if ((e.nativeEvent as InputEvent).inputType === 'deleteContentBackward') {
              e.preventDefault()
              action.current('input', { type: 'key', key: 'Backspace' })
            }
          }}
          onInput={(e) => {
            const field = e.currentTarget
            if (!(e.nativeEvent as InputEvent).isComposing && field.value) {
              action.current('input', { type: 'text', text: field.value.slice(0, 128) })
              field.value = ''
            }
          }}
        />
      )}
      <footer>
        <div>
          <button
            aria-label="缩小"
            disabled={zoom <= 1}
            onClick={() => {
              if (zoom <= 1.5) setPan(false)
              setZoom(zoom - 0.5)
            }}
          >
            −
          </button>
          <button
            aria-label="还原比例"
            onClick={() => {
              setPan(false)
              setZoom(1)
            }}
          >
            {zoom * 100}%
          </button>
          <button aria-label="放大" disabled={zoom >= 4} onClick={() => setZoom(zoom + 0.5)}>
            ＋
          </button>
          {zoom > 1 && (
            <button aria-pressed={pan} onClick={() => setPan(!pan)}>
              {pan ? '恢复操作' : '移动画布'}
            </button>
          )}
          <button aria-pressed={keyboard} onClick={() => setKeyboard(!keyboard)}>
            键盘
          </button>
          <button
            aria-label="向上滚动"
            onClick={() => action.current('input', { type: 'wheel', x: 0.5, y: 0.5, delta: -320 })}
          >
            ↑
          </button>
          <button
            aria-label="向下滚动"
            onClick={() => action.current('input', { type: 'wheel', x: 0.5, y: 0.5, delta: 320 })}
          >
            ↓
          </button>
        </div>
        <div>
          <button onClick={() => action.current('cancel')} disabled={!ready || !!error}>
            取消任务
          </button>
          <button
            className="rb-check"
            onClick={() => action.current('check')}
            disabled={!ready || !!error}
          >
            检查验证
          </button>
        </div>
      </footer>
      <small role="status">
        {notice ||
          (pan
            ? '拖动画布调整位置，点击「恢复操作」继续。'
            : '请核对上方网站地址。验证成功后自动继续，收起窗口可稍后接回。')}
      </small>
    </dialog>
  )
}

export function RemoteSessions() {
  const [items, setItems] = React.useState<any[]>([])
  const [current, setCurrent] = React.useState('')
  const [message, setMessage] = React.useState('')
  React.useEffect(() => {
    let live = true
    const refresh = async () => {
      const r = await request('list')
      if (!live) return
      setItems(r.items || [])
      setMessage(r.ok ? '' : r.message)
    }
    void refresh()
    const timer = setInterval(refresh, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [current])
  return (
    <Card
      title="远程浏览器"
      desc={
        message ||
        (items.length
          ? '在这里继续其他插件暂停的登录或人工验证。'
          : '暂无待处理的页面。遇到验证时可在这里远程操作，无需服务器桌面。')
      }
    >
      {items.map((item) => (
        <div key={item.id} className="rb-item">
          <span>{item.title}</span>
          <Btn small disabled={item.connected} onClick={() => setCurrent(item.id)}>
            {item.connected ? '操作中' : '接管页面'}
          </Btn>
        </div>
      ))}
      {current && <RemoteBrowser id={current} onClose={() => setCurrent('')} />}
    </Card>
  )
}
