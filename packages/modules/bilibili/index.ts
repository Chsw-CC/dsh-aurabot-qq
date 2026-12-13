import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { qrSessions } from '../../qr-sessions.ts'
import { startBiliQr, biliQrFailureMessage } from './qr.ts'
import { accountFile, writeSession } from './session.ts'
import { createBilibiliService } from './service.ts'

export const name = '哔哩哔哩账号'
export const kind = 'service'
export const description =
  '管理 B 站账号，为适配器和插件提供私信、评论、关注动态监听、动态发布和视频投稿。'
export const usage =
  '扫码添加账号后，可在「哔哩哔哩动态订阅」中订阅关注的博主。每个账号共用一次轮询，无需开启私信适配器。'
export function panel(_react, _h, ui) {
  return ui.BilibiliAccounts
}

export function apply(ctx: PluginContext) {
  const service = createBilibiliService(ctx)
  const { forget, ...provider } = service
  ctx.provide('bilibili', provider)
  const scans = qrSessions(startBiliQr, biliQrFailureMessage)
  function startScan(requestId: string) {
    return scans.start(requestId, async (key) => {
      const login = scans.credentials(key, requestId)
      if (!login) return { ok: false, message: '扫码授权已过期' }
      writeSession(accountFile(login.appId), login.clientSecret)
      return { ok: true, instance: login.appId }
    })
  }
  ctx.provide('bilibili-login', {
    async issue(signal: AbortSignal) {
      const ticket = startScan(randomBytes(16).toString('hex'))
      const cancel = () => scans.cancel(ticket)
      try {
        for (let i = 0; i < 40; i++) {
          await delay(250, undefined, { signal: AbortSignal.any([signal, ctx.signal]) })
          const scan = scans.status(ticket)
          if (scan.image) return { image: scan.image, cancel }
          if (scan.phase === 'failed') break
        }
        throw Error('哔哩哔哩扫码暂不可用')
      } catch (error) {
        cancel()
        throw error
      }
    },
  })
  ctx.on('dispose', () => scans.dispose())
  ctx.server.get('/bilibili/accounts', () => ({ ok: true, accounts: service.accounts() }), {
    access: 'panel',
  })
  ctx.server.post(
    '/bilibili/accounts/forget',
    async (req) => {
      const { uid } = await ctx.server.body(req)
      forget(uid)
      return { ok: true }
    },
    { access: 'panel' },
  )
  ctx.server.post(
    '/bilibili/scan',
    async (req) => {
      const { action, ticket, requestId } = await ctx.server.body(req)
      if (action === 'start') {
        return {
          ok: true,
          ticket: startScan(requestId),
        }
      }
      if (action === 'status') return { ok: true, ...scans.status(ticket) }
      if (action === 'cancel') {
        scans.cancel(ticket)
        return { ok: true }
      }
      return { ok: false, message: '无效的扫码操作' }
    },
    { access: 'panel' },
  )
}
