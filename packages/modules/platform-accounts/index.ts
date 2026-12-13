import { h, type ToolContext, type PlatformAccounts, type BilibiliService } from 'aurabot'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { createSessions } from './sessions.ts'
import { assertSite, platforms } from './sites.ts'

export const name = '平台账号管理'
export const kind = 'service'
export const botScoped = false
export const description = '集中管理信息平台的登录和验证，供本机的机器人、插件和适配器共用。'
export const inject = { optional: ['puppeteer', 'bilibili'] }
export const toolNames = ['platform_login_qr']
export const toolSummary = '仅限主人私聊，按主人明确要求发送信息平台的登录二维码。'

export function apply(ctx: PluginContext) {
  const sessions = createSessions(ctx)
  const { status, withPage, check, openLogin } = sessions
  const bilibili = () => ctx.get<BilibiliService>('bilibili') ?? undefined
  ctx.provide('platform-accounts', {
    status,
    withPage,
    check,
    openLogin,
    bilibili,
  } satisfies PlatformAccounts)
  const list = () => ({
    ok: true,
    browser: !!ctx.puppeteer,
    bili: !!bilibili()?.accounts,
    accounts: platforms.map(status),
  })
  ctx.server.get('/platform-accounts', list, { access: 'panel' })
  ctx.server.post(
    '/platform-accounts',
    async (req) => {
      const { action, site } = await ctx.server.body(req)
      assertSite(site)
      try {
        if (action === 'open') await openLogin(site)
        else if (action === 'check') await check(site)
        else if (action === 'cancel' || action === 'forget')
          await sessions.clear(site, action === 'forget')
        else if (action === 'qr') {
          const image = await sessions.login(site, 'qr')
          return { ...list(), image }
        } else return { ok: false, message: '不支持的操作' }
        return list()
      } catch (error) {
        return {
          ...list(),
          ok: false,
          message: error instanceof Error ? error.message : '访问失败',
        }
      }
    },
    { access: 'panel' },
  )

  const cooldown = new Map<string, number>()
  type Login = { issue(signal: AbortSignal): Promise<{ image: string; cancel(): void }> }
  ctx.tool((where: ToolContext) => {
    const { target, session } = where
    if (
      target?.type !== 'private' ||
      !session?.platformTurn ||
      session.authority !== 5 ||
      session.userId !== target.id ||
      !where.selfId
    )
      return []
    const owner = () => {
      const bot = ctx.bots.get(target.botId, target.platform)
      if (
        !ctx.scope.isActive ||
        !session.platformTurn ||
        session.authority !== 5 ||
        session.userId !== target.id ||
        ctx.root.config.debug ||
        !bot ||
        bot.status !== 'online' ||
        bot.selfId !== where.selfId ||
        !bot.supports('image', 'private') ||
        !ctx.root.config.owners?.some(
          (row) =>
            row.role !== 4 &&
            row.platform === bot.platform &&
            (!row.botId || row.botId === bot.id) &&
            row.userId === target.id,
        ) ||
        ctx.accessOf({
          bot,
          authority: 5,
          type: 'private',
          channelId: target.id,
          userId: target.id,
        }) !== 'owner'
      )
        return
      return bot
    }
    const choices = [
      ...(ctx.puppeteer ? platforms : []),
      ...(ctx.get('bilibili-login') ? ['B站'] : []),
    ]
    if (!choices.length || !owner()) return []
    return [
      {
        name: toolNames[0],
        description:
          '仅当主人在当前私聊明确要登录二维码时使用。二维码由系统直接私发，不能转发、代扫或代做验证。',
        properties: {
          site: { type: 'string', enum: choices },
          messageId: { type: 'string', description: '主人本轮请求登录的消息 ID' },
        },
        required: ['site', 'messageId'],
        async execute({ site, messageId }: { site: string; messageId: string }) {
          const source = () => (where.sourceMessage ?? session.sourceMessage)?.(messageId)
          const request = source()
          if (
            !owner() ||
            !choices.includes(site) ||
            !request ||
            request.userId !== target.id ||
            request.authority !== 5 ||
            !/登录|登陆|扫码|二维码/.test(request.text) ||
            !(site === 'B站'
              ? /[bB]\s*站|哔哩哔哩|bilibili/i.test(request.text)
              : site === '红果短剧'
                ? request.text.includes('红果')
                : request.text.includes(site))
          )
            return { ok: false, message: '请主人在私聊中明确请求登录二维码' }
          if ((cooldown.get(site) || 0) > Date.now())
            return { ok: false, message: '请稍后再请求二维码' }
          cooldown.set(site, Date.now() + 60000)
          let cancel: (() => unknown) | undefined
          try {
            let image: string | undefined
            if (site === 'B站') {
              const qr = await ctx.require<Login>('bilibili-login').issue(ctx.signal)
              image = qr.image
              cancel = qr.cancel
            } else {
              assertSite(site)
              image = await sessions.login(site, 'qr')
              if (image) cancel = () => sessions.clear(site)
            }
            const bot = owner()
            if (!bot || !image || source()?.authority !== 5) throw Error()
            const receipt = await bot.sendPrivateMessage(target.id, [
              h.text(
                site +
                  ' · 仅限本人登录此 AuraBot 实例，账号将供本机插件共用。请核对平台和设备再确认，切勿转发。',
              ),
              h.image(image),
            ])
            if (!ctx.text.sent(receipt)) throw Error()
            return { ok: true, message: '已私发二维码，等待本人扫码，尚未确认登录。' }
          } catch {
            await cancel?.()
            return {
              ok: false,
              message: '未发送二维码，请到平台账号管理检查登录状态或完成人工验证。',
            }
          }
        },
      },
    ]
  }, toolNames)
  return { checkService: () => !!ctx.puppeteer || !!bilibili() }
}
