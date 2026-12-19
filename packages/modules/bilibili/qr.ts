import { setTimeout as delay } from 'node:timers/promises'
import type { startQrConnect } from '@tencent-connect/qqbot-connector'

const passport = 'https://passport.bilibili.com/x/passport-login/web/qrcode/'
const cookieNames = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']

class BiliQrError extends Error {}
export const biliQrFailureMessage = (error: Error) =>
  error instanceof BiliQrError ? error.message : undefined

function loginCredentials(headers: Headers, redirectUrl?: string) {
  const cookies = new Map<string, string>()
  if (redirectUrl && URL.canParse(redirectUrl)) {
    const params = new URL(redirectUrl).searchParams
    for (const name of cookieNames) {
      const value = params.get(name)
      if (value) cookies.set(name, value.replace(/[,;\s\x00-\x1f\x7f]/g, encodeURIComponent))
    }
  }

  for (const line of headers.getSetCookie()) {
    const pair = line.split(';', 1)[0]
    const pos = pair.indexOf('=')
    const name = pair.slice(0, pos).trim()
    const value = pair.slice(pos + 1).trim()
    if (pos > 0 && cookieNames.includes(name) && value && !/[\s\x00-\x1f\x7f]/.test(value))
      cookies.set(name, value)
  }
  const appId = cookies.get('DedeUserID')
  if (!appId || !/^\d{1,32}$/.test(appId) || !cookies.has('SESSDATA') || !cookies.has('bili_jct'))
    throw new BiliQrError('手机已确认，但哔哩哔哩返回的登录凭据不完整，请重新扫码。')
  return { appId, appSecret: [...cookies].map(([key, value]) => key + '=' + value).join('; ') }
}

export const biliQr = (requestHttp: (url: string, init?: RequestInit) => Promise<Response>): typeof startQrConnect => (callbacks, options) => {
  const stop = new AbortController()
  const signal = options?.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal
  async function request(path: string) {
    const response = await requestHttp(passport + path, { signal, redirect: 'error' })
    if (!response.ok) throw new BiliQrError('哔哩哔哩扫码接口返回 HTTP ' + response.status)
    const result = (await response.json()) as {
      code: number
      data: { url: string; qrcode_key: string; code: number }
    }
    if (result.code !== 0 || !result.data)
      throw new BiliQrError(
        '哔哩哔哩扫码接口未返回有效状态' +
          (Number.isInteger(result.code) ? '（状态码 ' + result.code + '）' : ''),
      )
    return { data: result.data, headers: response.headers }
  }
  async function run() {
    while (!signal.aborted) {
      const {
        data: { url, qrcode_key },
      } = await request('generate')
      if (!url || !qrcode_key) throw new BiliQrError('哔哩哔哩返回的二维码无效，请重新获取。')
      callbacks.onQrDisplayed?.(url)
      while (!signal.aborted) {
        await delay(2000, undefined, { signal })
        const { data: state, headers } = await request(
          'poll?qrcode_key=' + encodeURIComponent(qrcode_key),
        )
        if (state.code === 86038) {
          callbacks.onQrExpired?.()
          break
        }
        if ([86101, 86090].includes(state.code)) continue
        if (state.code !== 0)
          throw new BiliQrError(
            '哔哩哔哩未完成扫码授权' +
              (Number.isInteger(state.code) ? '（状态码 ' + state.code + '）' : ''),
          )
        callbacks.onSuccess([loginCredentials(headers, state.url)])
        return
      }
    }
  }
  void run().catch((error) => {
    if (!signal.aborted)
      callbacks.onFailure(
        error instanceof BiliQrError
          ? error
          : new BiliQrError('无法读取哔哩哔哩扫码响应，请重新获取二维码。'),
      )
  })
  return () => stop.abort()
}

export const startBiliQr = biliQr((url, init) => fetch(url, init))
