import { browserStatus } from '../../../src/core/runtime/browser.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { Browser, LaunchOptions, Page } from 'puppeteer-core'

export const kind = 'service'
export const name = '浏览器'
export const description = '提供本机浏览器、独立的 Puppeteer 窗口和闲置页面回收。'

const observeInteraction = `(() => {
  if (globalThis.lastAurabotInteraction !== undefined) return;
  globalThis.lastAurabotInteraction = Date.now();
  const touch = event => { if (event.isTrusted) globalThis.lastAurabotInteraction = Date.now() };
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'pointermove']) {
    document.addEventListener(name, touch, { capture: true, passive: true })
  }
})()`

export function apply(ctx: PluginContext) {
  const browsers = new Set<Browser>()
  const pages = new Map<Page, number>()
  const closing = new Set<Page>()
  const activity = new Map<Page, () => Promise<number>>()
  let disposed = false
  const config = () => ctx.root.config.browser
  const status = (refresh = false) => browserStatus(refresh, config().executablePath)
  const observe = async (page: Page) => {
    if (page.isClosed() || pages.has(page) || disposed) return
    pages.set(page, Date.now())
    page.once('close', () => { pages.delete(page); activity.delete(page) })
    const session = await page.createCDPSession()
    let contextId: number | undefined
    const watchDocument = async () => {
      pages.set(page, Date.now())
      contextId = undefined
      const { frameTree } = await session.send('Page.getFrameTree')
      const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'aurabot-activity' })
      await session.send('Runtime.evaluate', { expression: observeInteraction, contextId: executionContextId })
      contextId = executionContextId
    }
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) void watchDocument().catch(() => {}) })
    activity.set(page, async () => {
      if (contextId === undefined) return 0
      const { result } = await session.send('Runtime.evaluate', { expression: 'globalThis.lastAurabotInteraction', contextId, returnByValue: true })
      return Number(result.value) || 0
    })
    await watchDocument()
  }
  const service = {
    executablePath: () => status().path,
    async launch(options: LaunchOptions = {}) {
      if (disposed) throw Error('浏览器服务已停用')
      const selected = options.executablePath || service.executablePath()
      if (!selected) throw Error(status().message)
      const { launch } = await import('puppeteer-core')
      if (disposed) throw Error('浏览器服务已停用')
      const browser = await launch({ ...options, executablePath: selected })
      if (disposed) { await browser.close(); throw Error('浏览器服务已停用') }
      browsers.add(browser)
      browser.once('disconnected', () => {
        browsers.delete(browser)
        for (const page of pages.keys()) if (page.browser() === browser) { pages.delete(page); activity.delete(page) }
      })
      browser.on('targetcreated', target => {
        if (target.type() === 'page') void target.page().then(page => page && observe(page)).catch(() => {})
      })
      try { await Promise.all((await browser.pages()).map(observe)) }
      catch (error) { await browser.close().catch(() => {}); throw error }
      return browser
    },
    touch(page: Page) { if (pages.has(page)) pages.set(page, Date.now()) },
  }
  const reap = async (page: Page, now: number, idleMs: number) => {
    if (closing.has(page)) return
    closing.add(page)
    try {
      const lastEvent = await activity.get(page)?.()
      const last = Math.max(lastEvent || 0, pages.get(page) || 0)
      if (now - last < idleMs) { if (pages.has(page)) pages.set(page, last); return }
      const browser = page.browser()
      await page.close()
      if (browser.connected && !browser.targets().some(target => target.type() === 'page')) await browser.close()
    } catch { /* 页面可能正在导航或已被插件关闭。 */ }
    finally { closing.delete(page) }
  }
  ctx.setInterval(15_000, () => {
    const idleMs = (config().idleMinutes || 10) * 60_000
    const now = Date.now()
    return Promise.all([...pages].filter(([, at]) => now - at >= idleMs).map(([page]) => reap(page, now, idleMs)))
  }, '回收闲置浏览器页面')
  ctx.effect(async () => {
    disposed = true
    await Promise.allSettled([...browsers].map(browser => browser.close()))
    pages.clear(); activity.clear()
  })
  ctx.provide('puppeteer', service)
  ctx.provide('browser', { status })
  return {
    status, serviceReady: () => status().found,
    async testService() {
      const browser = await service.launch({ headless: true })
      try { await browser.version() } finally { await browser.close() }
    },
  }
}
