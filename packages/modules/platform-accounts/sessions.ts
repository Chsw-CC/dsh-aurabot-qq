import { rmSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import type { BrowserInteraction } from '../../sdk/types/services.js'
import type { Browser, Page } from 'puppeteer-core'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type {
  AccountState,
  BrowserPlatform,
  PlatformAccountStatus,
  PlatformPage,
} from '../../sdk/types/platform-accounts.js'
import { assertSite, checkOrigin, inspect, prepareLogin, sites } from './sites.ts'

const reasons = {
  login: '需要扫码登录',
  verify: '需要在浏览器完成人工验证',
  restricted: '当前网络访问受限，暂不重试',
}
export class AccountRequired extends Error {
  readonly site: BrowserPlatform
  readonly state: keyof typeof reasons
  constructor(site: BrowserPlatform, state: keyof typeof reasons) {
    super(site + '：' + reasons[state])
    this.site = site
    this.state = state
  }
}
type Session = {
  browser: Browser
  page: Page
  mode: 'read' | 'qr' | 'remote'
  interaction?: BrowserInteraction
  cancel?: () => void
}
export function createSessions(ctx: PluginContext) {
  const active = new Map<BrowserPlatform, Session>()
  const locks = new Set<BrowserPlatform>()
  const states = new Map<
    BrowserPlatform,
    Pick<PlatformAccountStatus, 'state' | 'updated' | 'retryAt'>
  >()
  const directory = (site: BrowserPlatform) => ctx.dataDir('profiles', site)
  function mark(site: BrowserPlatform, state: AccountState) {
    const now = Date.now()
    states.set(site, {
      state,
      updated: now,
      retryAt:
        state === 'restricted'
          ? now + 6 * 3600000
          : state === 'verify' || state === 'login'
            ? now + 3600000
            : 0,
    })
    return state
  }
  function status(site: BrowserPlatform): PlatformAccountStatus {
    assertSite(site)
    const interactionId = active.get(site)?.interaction?.id
    const mode = active.get(site)?.mode
    return {
      site,
      state: 'unknown',
      updated: 0,
      retryAt: 0,
      ...states.get(site),
      pending: interactionId ? 'remote' : mode === 'qr' ? mode : null,
      interactionId,
      busy: locks.has(site),
    }
  }
  function guard(site: BrowserPlatform, state: AccountState) {
    if (state === 'login' || state === 'verify' || state === 'restricted') {
      mark(site, state)
      throw new AccountRequired(site, state)
    }
  }
  async function lock<T>(site: BrowserPlatform, work: () => Promise<T>) {
    assertSite(site)
    ctx.signal.throwIfAborted()
    if (locks.has(site)) throw Error(site + ' 正在使用，请稍后再试')
    locks.add(site)
    try {
      return await work()
    } finally {
      locks.delete(site)
    }
  }
  async function close(site: BrowserPlatform) {
    const s = active.get(site)
    if (!s) return
    s.interaction?.cancel()
    s.cancel?.()
    await s.browser.close().catch(() => {})
    if (active.get(site) === s) active.delete(site)
  }
  async function start(site: BrowserPlatform, mode: Session['mode']) {
    if (!ctx.puppeteer) throw Error('请启用内置浏览器服务')
    const browser = await ctx.puppeteer.launch({
      headless: true,
      userDataDir: directory(site),
      defaultViewport: { width: 1280, height: 800 },
      args: ['--mute-audio'],
    })
    try {
      ctx.signal.throwIfAborted()
      const page = (await browser.pages())[0] || (await browser.newPage())
      const s: Session = { browser, page, mode }
      active.set(site, s)
      browser.once('disconnected', () => {
        s.cancel?.()
        if (active.get(site) === s) active.delete(site)
      })
      if (mode === 'qr') {
        s.cancel = ctx.setTimeout(async () => {
          if (active.get(site) === s) await close(site)
        }, 180000)
      }
      return s
    } catch (error) {
      await browser.close().catch(() => {})
      throw error
    }
  }
  async function navigate(site: BrowserPlatform, page: Page, url: string) {
    checkOrigin(site, url)
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if ([403, 429].includes(res?.status() || 0)) guard(site, 'restricted')
    if (res && res.status() >= 400) throw Error(site + ' 页面返回 HTTP ' + res.status())
    await delay(1600, undefined, { signal: ctx.signal })
    return inspect(site, page)
  }
  function handoff(
    site: BrowserPlatform,
    s: Session,
    reason: 'login' | 'verify',
    signal?: AbortSignal,
  ) {
    if (s.interaction) return s.interaction
    let clearSince = 0
    let needsLogin = reason === 'login'
    const ticket = ctx.puppeteer.requestInteraction(s.page, {
      title: site + (needsLogin ? ' · 账号登录' : ' · 人工验证'),
      signal,
      async check() {
        const state = await inspect(site, s.page)
        if (state === 'restricted') {
          mark(site, state)
          ticket.cancel()
          return false
        }
        if (state === 'login') needsLogin = true
        if (state !== 'signedIn' && (state !== 'public' || needsLogin)) {
          clearSince = 0
          return false
        }
        if (!clearSince) clearSince = Date.now()
        if (Date.now() - clearSince < 900) return false
        mark(site, state)
        return true
      },
    })
    s.cancel?.()
    s.interaction = ticket
    void ticket.done.then(async () => {
      if (s.interaction === ticket) s.interaction = undefined
      if (s.mode !== 'read' && active.get(site) === s) await close(site)
    })
    return ticket
  }
  async function withPage<T>(
    site: BrowserPlatform,
    read: (page: PlatformPage) => Promise<T>,
    signal?: AbortSignal,
    onBlocked?: (state: 'login' | 'verify') => void,
  ) {
    return lock(site, async () => {
      signal?.throwIfAborted()
      if (active.has(site)) throw Error(site + ' 登录中，请先完成验证并检查状态')
      const session = await start(site, 'read')
      const { page, browser } = session
      let interruptions = 0
      let destination = ''
      async function ensure(state: AccountState) {
        if (state !== 'login' && state !== 'verify') return guard(site, state)
        mark(site, state)
        if (++interruptions > 3 || !ctx.puppeteer?.requestInteraction)
          throw new AccountRequired(site, state)
        const ticket = handoff(site, session, state, signal)
        try {
          onBlocked?.(state)
        } catch {}
        const result = await ticket.done
        signal?.throwIfAborted()
        ctx.signal.throwIfAborted()
        if (result !== 'completed') throw new AccountRequired(site, state)
        if (
          destination &&
          (new URL(page.url()).pathname !== new URL(destination).pathname ||
            new URL(page.url()).searchParams.get('keyword') !==
              new URL(destination).searchParams.get('keyword'))
        ) {
          await ensure(await navigate(site, page, destination))
        }
      }
      const abort = () => {
        void browser.close().catch(() => {})
      }
      signal?.addEventListener('abort', abort, { once: true })
      try {
        signal?.throwIfAborted()
        const scoped: PlatformPage = {
          url: () => page.url(),
          goto: async (url) => {
            destination = url
            try {
              await ensure(await navigate(site, page, url))
            } catch (error) {
              if (error instanceof AccountRequired) throw error
              const state = await inspect(site, page).catch(() => 'unknown' as const)
              if (state !== 'verify' && state !== 'login') throw error
              await ensure(state)
            }
          },
          videoFrame: async () => {
            await ensure(await inspect(site, page))
            const video = await page.$('video')
            if (!video) return
            const visible = await page.evaluate(`(() => {
              const video = document.querySelector('video')
              if (!video || !video.currentTime) return false
              const r = video.getBoundingClientRect()
              if (r.width < 120 || r.height < 100 || r.width > 1500 || r.height > 1080) return false
              return [0.15,0.5,0.85].every(f=>document.elementFromPoint(r.left+r.width*f,r.top+r.height*f)===video)
            })()`)
            if (!visible) return
            return video
              .screenshot({ type: 'jpeg', quality: 75, encoding: 'base64' })
              .catch(() => undefined)
          },
          waitForSelector: async (selector, options) => {
            try {
              return await page.waitForSelector(selector, options)
            } catch (error) {
              const state = await inspect(site, page).catch(() => 'unknown' as const)
              if (state === 'login' || state === 'verify') {
                await ensure(state)
                return page.waitForSelector(selector, options)
              }
              guard(site, state)
              throw error
            }
          },
          evaluate: async <R>(script: string) => {
            await ensure(await inspect(site, page))
            let result: R
            try {
              result = (await page.evaluate(script)) as R
            } catch (error) {
              const next = await inspect(site, page).catch(() => 'unknown' as const)
              if (next !== 'verify' && next !== 'login') throw error
              await ensure(next)
              result = (await page.evaluate(script)) as R
            }
            const state = await inspect(site, page)
            if (state === 'verify' || state === 'login') {
              await ensure(state)
              return (await page.evaluate(script)) as R
            }
            guard(site, state)
            return result
          },
        }
        let value: T
        try {
          value = await read(scoped)
        } catch (error) {
          if (
            !(error instanceof AccountRequired) &&
            !page.isClosed() &&
            page.url().startsWith('https://')
          ) {
            const state = await inspect(site, page).catch(() => 'unknown' as const)
            guard(site, state)
          }
          throw error
        }
        if (!page.isClosed() && page.url().startsWith('https://')) {
          const state = await inspect(site, page)
          await ensure(state)
          mark(site, await inspect(site, page))
        }
        signal?.throwIfAborted()
        ctx.signal.throwIfAborted()
        return value
      } finally {
        signal?.removeEventListener('abort', abort)
        await close(site)
      }
    })
  }
  async function login(site: BrowserPlatform, mode: 'remote' | 'qr') {
    if (active.get(site)?.interaction) {
      if (mode === 'remote') return
      throw Error('请在远程窗口完成验证')
    }
    return lock(site, async () => {
      await close(site)
      const session = await start(site, mode)
      const { page } = session
      try {
        await navigate(site, page, sites[site].home)
        await delay(1800, undefined, { signal: ctx.signal })
        const state = mark(site, await prepareLogin(site, page))
        if (state === 'restricted') guard(site, state)
        if (mode === 'remote' || state === 'verify') {
          if (state === 'signedIn') {
            await close(site)
            return
          }
          handoff(site, session, state === 'verify' ? 'verify' : 'login')
          return
        }
        if (state === 'signedIn') throw Error(site + ' 已登录')
        if (state !== 'login') guard(site, state)
        const code = await page
          .waitForSelector(sites[site].qr, { visible: true, timeout: 7000 })
          .catch(() => null)
        checkOrigin(site, page.url())
        const result = await inspect(site, page)
        if (result === 'verify') {
          mark(site, result)
          handoff(site, session, 'verify')
          return
        }
        if (result !== 'login') guard(site, result)
        const box = await code?.boundingBox()
        if (
          !code ||
          !box ||
          box.width < 90 ||
          box.width > 480 ||
          Math.abs(box.height - box.width) > 8
        )
          throw Error('未找到登录二维码，请在平台账号管理打开远程窗口')
        const image = await code.screenshot({ type: 'png', encoding: 'base64' })
        const poll = ctx.setInterval(
          async () => {
            if (active.get(site)?.page !== page || page.isClosed()) {
              poll()
              return
            }
            if (locks.has(site)) return
            await lock(site, async () => {
              const next = await inspect(site, page).catch(() => 'unknown' as const)
              if (next === 'signedIn' || next === 'verify' || next === 'restricted') {
                mark(site, next)
                poll()
                if (next === 'verify') handoff(site, session, 'verify')
                else await close(site)
              }
            })
          },
          4000,
          site + ' 扫码状态',
        )
        page.once('close', () => poll())
        return 'data:image/png;base64,' + image
      } catch (error) {
        await close(site)
        throw error
      }
    })
  }
  async function check(site: BrowserPlatform) {
    if (active.get(site)?.interaction) return status(site)
    await lock(site, async () => {
      const existing = active.get(site)
      const { page } = existing ?? (await start(site, 'read'))
      try {
        if (!existing) await navigate(site, page, sites[site].home)
        await delay(1200, undefined, { signal: ctx.signal })
        const state = mark(site, await inspect(site, page))
        if (existing && (state === 'signedIn' || state === 'public')) await close(site)
      } finally {
        if (!existing) await close(site)
      }
    })
    return status(site)
  }
  async function clear(site: BrowserPlatform, forget = false) {
    if (!forget && active.get(site)?.interaction) {
      active.get(site)?.interaction.cancel()
      return
    }
    return lock(site, async () => {
      await close(site)
      if (forget) {
        rmSync(directory(site), { recursive: true, force: true })
        states.delete(site)
      }
    })
  }
  ctx.on('dispose', () => Promise.allSettled([...active.keys()].map(close)))
  return {
    status,
    withPage,
    check,
    clear,
    login,
    openLogin: async (site: BrowserPlatform) => {
      await login(site, 'remote')
    },
  }
}
