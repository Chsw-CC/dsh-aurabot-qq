export class TelegramError extends Error {
  constructor(code: number, description: string, retryAfter = 0) {
    super(description)
    this.code = code
    this.retryAfter = retryAfter
  }
  readonly code: number
  readonly retryAfter: number
}

interface Reply<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
  parameters?: { retry_after?: number }
}

export function telegramApi(token: string, endpoint: string, lifetime: AbortSignal) {
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new Error('Telegram Bot Token 格式无效')
  const url = new URL(endpoint)
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' || local && url.protocol === 'http:')) {
    throw new Error('Bot API 地址需要 HTTPS，本机服务支持 HTTP')
  }
  const base = url.href.replace(/\/$/, '') + '/bot' + token + '/'
  return async function call<T>(method: string, body: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(method)) throw new Error('Telegram API 方法名无效')
    const response = await fetch(base + method, { method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.any([lifetime, AbortSignal.timeout(timeoutMs)]) })
    const data = await response.json().catch(() => null) as Reply<T> | null
    if (!response.ok || !data?.ok) {
      const code = data?.error_code || response.status
      throw new TelegramError(code, (data?.description || 'Telegram API ' + code).replaceAll(token, '[token]'),
        data?.parameters?.retry_after)
    }
    return data.result as T
  }
}
export type Api = ReturnType<typeof telegramApi>
