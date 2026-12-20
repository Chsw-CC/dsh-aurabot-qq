import { apifoxFetch } from '../../net/apifox.ts'
import type { RequestOptions as HttpOptions } from '../../../types/plugin/http.ts'

export function createHttpClient(
  raw: {
    fetch(url: string | URL, init?: RequestInit): Promise<Response>
    providerSignal?: AbortSignal
  },
  defaults: HttpOptions = {},
  emit?: (name: string, ...args: any[]) => void,
) {
  const request = async (method: string, path: string | URL, config: HttpOptions = {}) => {
    const opts = { ...defaults, ...config, method }
    const headers = new Headers(defaults.headers)
    new Headers(config.headers).forEach((v, k) => headers.set(k, v))
    opts.headers = headers
    emit?.('http/config', opts)
    const url = new URL(path, opts.baseURL)
    for (const [k, v] of Object.entries({ ...defaults.params, ...opts.params })) {
      if (v != null)
        for (const item of Array.isArray(v) ? v : [v]) url.searchParams.append(k, String(item))
    }
    const { data, timeout, responseType, validateStatus, baseURL, params, ...init } = opts
    let body = init.body
    if (data != null) {
      if (
        typeof data === 'string' ||
        data instanceof URLSearchParams ||
        data instanceof FormData ||
        data instanceof Blob ||
        data instanceof ArrayBuffer ||
        ArrayBuffer.isView(data) ||
        data instanceof ReadableStream
      )
        body = data as RequestInit['body']
      else {
        body = JSON.stringify(data)
        if (!headers.has('content-type')) headers.set('content-type', 'application/json')
      }
    }
    const signals = [
      raw.providerSignal,
      init.signal,
      timeout > 0 && AbortSignal.timeout(timeout),
    ].filter((s): s is AbortSignal => !!s)
    const options = { ...init, body, signal: signals.length ? AbortSignal.any(signals) : undefined }
    options.signal?.throwIfAborted()
    emit?.('http/fetch-init', url, options, opts)
    const res = await raw.fetch(url, options)
    let result: unknown
    if (method === 'HEAD') result = res.headers
    else if (responseType === 'stream') result = res.body
    else if (responseType === 'arraybuffer') result = await res.arrayBuffer()
    else if (responseType === 'blob') result = await res.blob()
    else if (responseType === 'formdata') result = await res.formData()
    else if (responseType === 'json') result = await res.json()
    else {
      const text = await res.text()
      result = text
      if (!responseType && text) {
        try {
          result = JSON.parse(text)
        } catch {}
      }
    }
    const response = {
      data: result,
      url: res.url,
      headers: res.headers,
      status: res.status,
      statusText: res.statusText,
    }
    if (!(validateStatus ? validateStatus(res.status) : res.ok))
      throw Object.assign(new Error('HTTP ' + res.status + ' ' + res.statusText), { response })
    return response
  }
  const call = (
    methodOrPath: string | URL,
    pathOrConfig?: string | URL | HttpOptions,
    config?: HttpOptions,
  ) =>
    typeof pathOrConfig === 'string' || pathOrConfig instanceof URL
      ? request(String(methodOrPath).toUpperCase(), pathOrConfig, config)
      : request((pathOrConfig?.method || 'GET').toUpperCase(), methodOrPath, pathOrConfig)
  const read = (method: string) => async (url: string | URL, config?: HttpOptions) =>
    (await request(method, url, config)).data
  const send =
    (method: string) => async (url: string | URL, data?: unknown, config?: HttpOptions) =>
      (await request(method, url, { ...config, data })).data
  return Object.assign(call, raw, {
    apifox: (input: string | URL | Request, init?: RequestInit) =>
      apifoxFetch((url, options) => raw.fetch(url, options), input, init),
    get: read('GET'),
    delete: read('DELETE'),
    head: read('HEAD'),
    post: send('POST'),
    patch: send('PATCH'),
    put: send('PUT'),
    config: defaults,
    extend: (config: HttpOptions) =>
      createHttpClient(
        raw,
        {
          ...defaults,
          ...config,
          headers: {
            ...Object.fromEntries(new Headers(defaults.headers)),
            ...Object.fromEntries(new Headers(config.headers)),
          },
        },
        emit,
      ),
  })
}
