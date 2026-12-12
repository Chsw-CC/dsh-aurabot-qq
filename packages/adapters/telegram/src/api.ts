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
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  ) {
    throw new Error('Bot API 地址需要 HTTPS，本机服务支持 HTTP')
  }
  const base = url.href.replace(/\/$/, '') + '/bot' + token + '/'
  async function call<T>(
    method: string,
    body: Record<string, unknown> | FormData = {},
    timeoutMs = 15_000,
  ): Promise<T> {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(method)) throw new Error('Telegram API 方法名无效')
    if (!(body instanceof FormData) && Object.values(body).some((value) => value instanceof Blob)) {
      const form = new FormData()
      for (const [key, value] of Object.entries(body)) {
        if (value == null) continue
        form.set(
          key,
          value instanceof Blob || typeof value === 'string' ? value : JSON.stringify(value),
        )
      }
      body = form
    }
    const response = await fetch(base + method, {
      method: 'POST',
      redirect: 'error',
      headers: body instanceof FormData ? {} : { 'content-type': 'application/json' },
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.any([lifetime, AbortSignal.timeout(timeoutMs)]),
    })
    const data = (await response.json().catch(() => null)) as Reply<T> | null
    if (!response.ok || !data?.ok) {
      const code = data?.error_code || response.status
      throw new TelegramError(
        code,
        (data?.description || 'Telegram API ' + code).replaceAll(token, '[token]'),
        data?.parameters?.retry_after,
      )
    }
    return data.result as T
  }
  async function download(id: string, mime = 'application/octet-stream') {
    const file = await call<{ file_path: string; file_size?: number }>('getFile', { file_id: id })
    const limit = 20 * 1024 * 1024
    if (
      !file.file_path ||
      file.file_size > limit ||
      !file.file_path
        .split('/')
        .every((part) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')
    )
      throw Error('Telegram 文件路径或大小无效')
    const res = await fetch(
      url.href.replace(/\/$/, '') + '/file/bot' + token + '/' + file.file_path,
      {
        redirect: 'error',
        signal: AbortSignal.any([lifetime, AbortSignal.timeout(30000)]),
      },
    )
    if (!res.ok) throw Error('Telegram 附件下载失败 ' + res.status)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > limit) throw Error('Telegram 附件超过下载上限')
      chunks.push(Buffer.from(chunk))
    }
    return (
      'data:' +
      (/^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream') +
      ';base64,' +
      Buffer.concat(chunks).toString('base64')
    )
  }
  return Object.assign(call, { download })
}
export type Api = ReturnType<typeof telegramApi>
