import { setInterval as interval } from 'node:timers/promises'
import { isAbsolute, extname } from 'node:path'
import { readAudio } from '../../src/core/message/media/audio-input.ts'
import { dataDir } from '../../src/core/store/index.ts'
import { fetchImage } from '../../src/core/net/index.ts'
import { mimeOf } from '../../src/core/message/media/inspect.ts'
import { Bot } from '../../src/core/bot/index.ts'
import { normalize } from '../../src/core/message/element/element.ts'
import type { Element, ElementSource } from '../../src/types/core/element.ts'
import type { BotStatus, Capability, SendOptions } from '../../src/types/adapter/bot.ts'

export async function mediaBlob(src: string, signal: AbortSignal, audio = false) {
  if (audio && (isAbsolute(src) || src.startsWith('file:'))) {
    const data = await readAudio(src, dataDir('media'))
    const extension = extname(src).slice(1).toLowerCase()
    const mime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' }[
      extension
    ]
    return new Blob([Uint8Array.from(data)], { type: mime || 'application/octet-stream' })
  }
  const inline = /^data:([\w./+-]+);base64,/i.exec(src)
  const bytes = await fetchImage(inline ? 'base64://' + src.slice(inline[0].length) : src, {
    signal,
    allowLocal: false,
  })
  return new Blob([Uint8Array.from(bytes)], { type: inline?.[1] || mimeOf(bytes) || 'application/octet-stream' })
}

export function fallback(e: Element): string {
  return String(
    e.attrs.content ||
      e.attrs.text ||
      e.attrs.alt ||
      e.children?.map(fallback).join('') ||
      (['voice', 'audio'].includes(e.type)
        ? '[语音]'
        : e.type === 'at'
          ? '@' + (e.attrs.name || e.attrs.id)
          : e.type === 'text'
            ? ''
            : '[' + e.type + ']'),
  )
}

export class MessagingBot extends Bot {
  status: BotStatus = 'online'
  readonly platform: string
  readonly id: string
  readonly selfId: string
  readonly nickname: string
  private capabilities: Capability[]
  private transmit: (id: string, direct: boolean, elements: Element[], options?: SendOptions) => Promise<unknown>

  constructor(
    platform: string,
    id: string,
    selfId: string,
    nickname: string,
    capabilities: Capability[],
    transmit: MessagingBot['transmit'],
  ) {
    super()
    this.platform = platform
    this.id = id
    this.selfId = selfId
    this.nickname = nickname
    this.capabilities = capabilities
    this.transmit = transmit
  }
  get user() {
    return { id: this.selfId, name: this.nickname, isBot: true }
  }
  async getSelf() {
    return this.user
  }
  supports(cap: Capability) {
    return this.capabilities.includes(cap)
  }
  sendMessage(channel: string, content: ElementSource, options?: SendOptions) {
    return this.transmit(channel, false, normalize(content), options)
  }
  sendPrivateMessage(user: string, content: ElementSource, options?: SendOptions) {
    return this.transmit(user, true, normalize(content), options)
  }
}

// 握手由协议决定。首次建立失败交给宿主报告，运行中断线自动重连。
export async function subscribe(
  signal: AbortSignal,
  bot: MessagingBot,
  url: () => string,
  opened: (ws: WebSocket, ready: () => void) => void,
  message: (data: any, ready: () => void) => void,
  status: () => void,
  timeout = 20000,
  retryLimit = 30000,
  heartbeat?: (ws: WebSocket) => void,
  initialNodes = 1,
  handshakeTimeout = timeout,
) {
  let socket: WebSocket
  let stopped = false
  let established = false
  let retry: ReturnType<typeof setTimeout>
  let backoff = 1000
  const stop = () => {
    stopped = true
    clearTimeout(retry)
    socket?.close()
  }
  signal.throwIfAborted()
  signal.addEventListener('abort', stop, { once: true })
  await new Promise<void>((resolve, reject) => {
    function connect() {
      const ws = (socket = new WebSocket(url()))
      ws.binaryType = 'arraybuffer'
      let active = false
      let reason: string
      let timer = setTimeout(() => ws.close(), handshakeTimeout)
      const beat = new AbortController()
      async function keepAlive() {
        try {
          for await (const _ of interval(30000, undefined, { signal: beat.signal })) {
            if (active && ws.readyState === 1) heartbeat(ws)
          }
        } catch {
          if (!beat.signal.aborted) ws.close()
        }
      }
      if (heartbeat) void keepAlive()
      const ready = () => {
        if (active || stopped) return
        clearTimeout(timer)
        active = established = true
        backoff = 1000
        bot.status = 'online'
        status()
        resolve()
      }
      ws.onopen = () => {
        clearTimeout(timer)
        timer = setTimeout(() => ws.close(), timeout)
        try {
          opened(ws, ready)
        } catch {
          ws.close()
        }
      }
      ws.onmessage = (e) => {
        if (!stopped)
          try {
            message(e.data, ready)
          } catch (error) {
            reason = error instanceof Error ? error.message : '平台消息解码失败'
            ws.close()
          }
      }
      ws.onerror = () => ws.close()
      ws.onclose = () => {
        clearTimeout(timer)
        beat.abort()
        bot.status = reason ? 'error' : 'offline'
        status()
        if (!established && !reason && !stopped && --initialNodes > 0) {
          connect()
          return
        }
        if (!established) {
          signal.removeEventListener('abort', stop)
          reject(Error(reason || bot.platform + ' 连接或登录失败'))
          return
        }
        if (!stopped && !reason) {
          retry = setTimeout(connect, backoff)
          backoff = Math.min(backoff * 2, retryLimit)
        }
      }
    }
    connect()
  })
  return (data: string | Uint8Array) => {
    if (socket.readyState !== 1 || bot.status !== 'online') throw Error('机器人未连接')
    socket.send(data)
  }
}
