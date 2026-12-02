import { setTimeout as delay } from 'node:timers/promises'
import type { startQrConnect } from '@tencent-connect/qqbot-connector'

const passport = 'https://passport.bilibili.com/x/passport-login/web/qrcode/'

export const startBiliQr: typeof startQrConnect = (callbacks, options) => {
  const stop = new AbortController()
  const signal = options?.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal
  async function request(path: string) {
    const response = await fetch(passport + path, { signal, redirect: 'error' })
    const result = (await response.json()) as {
      code: number
      data: { url: string; qrcode_key: string; code: number }
    }
    if (!response.ok || result.code !== 0) throw Error('获取哔哩哔哩扫码状态失败')
    return result.data
  }
  async function run() {
    while (!signal.aborted) {
      const { url, qrcode_key } = await request('generate')
      if (!url || !qrcode_key) throw Error('二维码无效')
      callbacks.onQrDisplayed?.(url)
      while (!signal.aborted) {
        await delay(2000, undefined, { signal })
        const state = await request('poll?qrcode_key=' + encodeURIComponent(qrcode_key))
        if (state.code === 86038) {
          callbacks.onQrExpired?.()
          break
        }
        if ([86101, 86090].includes(state.code)) continue
        if (state.code !== 0) throw Error('哔哩哔哩扫码失败')
        const values = new URL(state.url).searchParams
        const id = values.get('DedeUserID')
        if (!id || !values.get('SESSDATA') || !values.get('bili_jct')) throw Error('扫码凭据不完整')
        const cookie = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']
          .filter((k) => values.has(k))
          .map((k) => k + '=' + values.get(k)!.replace(/[;\r\n]/g, encodeURIComponent))
          .join('; ')
        callbacks.onSuccess([{ appId: id, appSecret: cookie }])
        return
      }
    }
  }
  void run().catch(() => callbacks.onFailure(Error('哔哩哔哩扫码登录失败')))
  return () => stop.abort()
}
